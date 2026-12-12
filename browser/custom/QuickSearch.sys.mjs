/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { UrlbarProvider } from "moz-src:///browser/components/urlbar/UrlbarUtils.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  ProvidersManager:
    "moz-src:///browser/components/urlbar/UrlbarProvidersManager.sys.mjs",
  UrlbarResult: "chrome://browser/content/urlbar/UrlbarResult.mjs",
  UrlbarShared: "chrome://browser/content/urlbar/UrlbarShared.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const ENABLED_PREF = "browser.custom.quickSearch.enabled";
const URL_PREF = "browser.custom.quickSearch.url";
const PASSWORD_PREF = "browser.custom.quickSearch.password";
const PASSWORD_FILE_PREF = "browser.custom.quickSearch.passwordFile";
const PASSWORD_HEADER = "x-read2-password";

/** Rows listed at most when the site doesn't say, places first. */
export const QUICK_LIMIT = 5;

/** How long typing has to pause before the site is asked. */
export const DEBOUNCE_MS = 100;

/** How long the site is waited for before the rows go on without it. */
const TIMEOUT_MS = 3000;

/** The site's drawings for each kind of row, the same on every row. */
const ICONS = {
  place: "chrome://browser/content/custom/icons/home.svg",
  history: "chrome://browser/content/custom/icons/history.svg",
  typed: "chrome://browser/content/custom/icons/link.svg",
};

/**
 * @typedef {object} Row
 * @property {string} name
 *   What it's listed as.
 * @property {string} href
 *   The full address it opens.
 * @property {keyof ICONS} kind
 *   Where it comes from, which picks its icon.
 */

/**
 * @param {string} text
 * @returns {string}
 *   The page on Levi's site that asks the /ai agent `text`, through the
 *   site's gatekeeper.
 */
export function askURL(text) {
  let url = new URL("/home", Services.prefs.getStringPref(URL_PREF, ""));
  url.searchParams.set("ask", text.trim());
  return url.href;
}

/**
 * The site's password: browser.custom.quickSearch.password if set, or else
 * the file the desktop keeps it in.
 *
 * @returns {Promise<string>}
 */
async function readPassword() {
  let password = Services.prefs.getStringPref(PASSWORD_PREF, "").trim();
  if (password) {
    return password;
  }
  let path = Services.prefs.getStringPref(PASSWORD_FILE_PREF, "");
  // Tests run on Levi's computer must never send his real password, or reach
  // the site at all.
  if (
    !path ||
    (Cu.isInAutomation && !Services.prefs.prefHasUserValue(PASSWORD_FILE_PREF))
  ) {
    return "";
  }
  if (path.startsWith("~/")) {
    path = PathUtils.join(
      Services.dirsvc.get("Home", Ci.nsIFile).path,
      ...path.slice(2).split("/")
    );
  }
  try {
    return (await IOUtils.readUTF8(path)).trim();
  } catch {
    return "";
  }
}

/**
 * @param {AbortSignal} signal
 * @returns {Promise<void>}
 *   Resolves once DEBOUNCE_MS pass, or rejects as soon as `signal` aborts.
 */
function pause(signal) {
  return new Promise((resolve, reject) => {
    let timer = lazy.setTimeout(resolve, DEBOUNCE_MS);
    signal.addEventListener(
      "abort",
      () => {
        lazy.clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true }
    );
  });
}

/**
 * @param {string} text
 * @param {number} limit
 * @param {Set<string>} skip
 *   Addresses already listed.
 * @returns {Promise<Row[]>}
 *   Pages in the browser's history whose title or address holds `text`, the
 *   most recently visited first, as /home fills from its device's history.
 */
async function matchHistory(text, limit, skip) {
  if (limit <= 0 || !text.trim()) {
    return [];
  }
  let db = await lazy.PlacesUtils.promiseDBConnection();
  let rows = await db.executeCached(
    `SELECT url, title FROM moz_places
     WHERE last_visit_date NOTNULL AND hidden = 0
       AND (IFNULL(title, '') || ' ' || url) LIKE :pattern ESCAPE '/'
     ORDER BY last_visit_date DESC
     LIMIT :limit`,
    {
      pattern: `%${text.replace(/[/%_]/g, "/$&")}%`,
      limit: limit + skip.size,
    }
  );
  let found = [];
  for (let row of rows) {
    let href = row.getResultByName("url");
    if (skip.has(href)) {
      continue;
    }
    skip.add(href);
    found.push({
      name: row.getResultByName("title") || href.replace(/^https?:\/\//, ""),
      href,
      kind: "history",
    });
    if (found.length == limit) {
      break;
    }
  }
  return found;
}

/**
 * Lists /home's places to go in the address bar as it's typed in, before
 * anything else: the places levihanlen.com/api/search/quick finds for what's
 * typed, in its order, then the browser's history, five rows in all, numbered
 * for Ctrl/Cmd+1-9. Enter opens the first, unless what's typed is a web
 * address, which then comes first. With no rows the address bar is left to
 * Firefox, where a web address goes to its site and anything else to the
 * default engine, levihanlen.com/search.
 */
export class UrlbarProviderQuickSearch extends UrlbarProvider {
  /**
   * @type {WeakMap<UrlbarQueryContext, Row[]>}
   *   The rows found for each query.
   */
  #rows = new WeakMap();

  /**
   * @type {WeakMap<UrlbarQueryContext, AbortController>}
   *   Each query's question to the site, until it's answered.
   */
  #asking = new WeakMap();

  get name() {
    return "CustomQuickSearch";
  }

  get type() {
    return lazy.UrlbarShared.PROVIDER_TYPE.HEURISTIC;
  }

  // Above every built-in provider, so when it has rows they're the only ones.
  getPriority() {
    return 1;
  }

  async isActive(queryContext) {
    let text = queryContext.searchString;
    if (
      !Services.prefs.getBoolPref(ENABLED_PREF, false) ||
      !text.trim() ||
      text.trimStart().startsWith("@") ||
      queryContext.searchMode ||
      queryContext.restrictSource ||
      queryContext.restrictToken
    ) {
      return false;
    }
    let asking = new AbortController();
    this.#asking.set(queryContext, asking);
    let found;
    try {
      found = await QuickSearch.search(text, asking.signal);
    } catch {
      return false;
    } finally {
      this.#asking.delete(queryContext);
    }
    if (queryContext.canceled) {
      return false;
    }
    let { places, limit } = found;
    let fixup = queryContext.fixupInfo;
    let typed =
      fixup?.href && !fixup.isSearch
        ? [
            {
              name: queryContext.trimmedSearchString,
              href: fixup.href,
              kind: "typed",
            },
          ]
        : [];
    places = places.filter(place => place.href != fixup?.href);
    let listed = new Set([...typed, ...places].map(row => row.href));
    let history = await matchHistory(text, limit - places.length, listed);
    if (!places.length && !history.length) {
      return false;
    }
    this.#rows.set(queryContext, [...typed, ...places, ...history]);
    return true;
  }

  cancelQuery(queryContext) {
    this.#asking.get(queryContext)?.abort();
  }

  startQuery(queryContext, addCallback) {
    // OTHER_LOCAL, since the address bar drops history results while history
    // suggestions are off.
    this.#rows.get(queryContext)?.forEach((row, index) => {
      addCallback(
        this,
        new lazy.UrlbarResult({
          type: lazy.UrlbarShared.RESULT_TYPE.URL,
          source: lazy.UrlbarShared.RESULT_SOURCE.OTHER_LOCAL,
          heuristic: index == 0,
          suggestedIndex: index == 0 ? undefined : index,
          payload: {
            url: row.href,
            title: `${index + 1}. ${row.name}`,
            icon: ICONS[row.kind],
          },
        })
      );
    });
  }
}

/**
 * Asks levihanlen.com/api/search/quick for the places matching what's typed,
 * once typing pauses, and adds the address bar's provider and keys. The site
 * ranks them, the same way as /home.
 */
export const QuickSearch = {
  _provider: null,

  _start() {
    if (this._provider) {
      return;
    }
    this._provider = new UrlbarProviderQuickSearch();
    lazy.ProvidersManager.getInstanceForSap("urlbar").registerProvider(
      this._provider
    );
  },

  /**
   * Waits DEBOUNCE_MS, then asks the site for the places matching `text`.
   * Aborting `signal` drops the question, before it's sent or while it's
   * being answered. A failed or slow answer is no places.
   *
   * @param {string} text
   * @param {AbortSignal} signal
   * @returns {Promise<{places: Row[], limit: number}>}
   *   Rejects only if `signal` aborts.
   */
  async search(text, signal) {
    let none = { places: [], limit: QUICK_LIMIT };
    await pause(signal);
    let password = await readPassword();
    signal.throwIfAborted();
    let url = Services.prefs.getStringPref(URL_PREF, "");
    if (!password || !url) {
      return none;
    }
    url = new URL(url);
    url.searchParams.set("q", text);
    let request = new AbortController();
    let stop = () => request.abort(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    let timer = lazy.setTimeout(() => request.abort(), TIMEOUT_MS);
    try {
      let response = await fetch(url, {
        headers: { [PASSWORD_HEADER]: password },
        credentials: "omit",
        cache: "no-store",
        signal: request.signal,
      });
      if (!response.ok) {
        console.error(`QuickSearch: ${url.origin} answered ${response.status}`);
        return none;
      }
      let { results, limit } = await response.json();
      limit = Number.isInteger(limit) && limit > 0 ? limit : QUICK_LIMIT;
      return {
        places: results
          .filter(
            place =>
              typeof place?.name == "string" && typeof place?.href == "string"
          )
          .slice(0, limit)
          .map(({ name, href }) => ({ name, href, kind: "place" })),
        limit,
      };
    } catch (error) {
      signal.throwIfAborted();
      console.error("QuickSearch:", error);
      return none;
    } finally {
      lazy.clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
  },

  initWindow(window) {
    if (Services.prefs.getBoolPref(ENABLED_PREF, false)) {
      this._start();
      window.addEventListener("keydown", event => this.onKeyDown(event), true);
    }
  },

  /**
   * In the address bar, Ctrl/Cmd+Enter asks the /ai agent what's typed, and
   * Ctrl/Cmd+1-9 opens that row. They take the place of Ctrl+Enter adding
   * www. and .com, and of the keys for tabs, which a window with one tab
   * doesn't use.
   *
   * @param {KeyboardEvent} event
   */
  onKeyDown(event) {
    let window = event.currentTarget;
    let { gURLBar } = window;
    if (
      !gURLBar ||
      event.target != gURLBar.inputField ||
      !(event.ctrlKey || event.metaKey) ||
      event.altKey ||
      event.shiftKey ||
      event.isComposing
    ) {
      return;
    }
    if (event.key == "Enter") {
      let text = gURLBar.value.trim();
      if (!text || gURLBar.getAttribute("pageproxystate") == "valid") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      gURLBar.handleRevert();
      window.openTrustedLinkIn(askURL(text), "current");
      window.gBrowser.selectedBrowser.focus();
      return;
    }
    let digit = event.code.match(/^(?:Digit|Numpad)([1-9])$/)?.[1];
    let index = digit - 1;
    if (!digit || !gURLBar.view.getResultAtIndex(index)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    gURLBar.view.selectedRowIndex = index;
    gURLBar.handleCommand();
  },
};
