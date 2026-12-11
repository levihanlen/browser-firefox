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
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const ENABLED_PREF = "browser.custom.quickSearch.enabled";
const URL_PREF = "browser.custom.quickSearch.url";
const PASSWORD_PREF = "browser.custom.quickSearch.password";
const PASSWORD_FILE_PREF = "browser.custom.quickSearch.passwordFile";
const REFRESH_PREF = "browser.custom.quickSearch.refreshMinutes";
const PASSWORD_HEADER = "x-read2-password";

/** Rows listed at most, places first, as /home lists them. */
export const QUICK_LIMIT = 5;

/**
 * @typedef {object} Place
 * @property {string} name
 *   What it is called, which is what is matched.
 * @property {string} href
 *   The full address it opens.
 */

/**
 * @param {Place[]} places
 * @param {string} text
 * @returns {Place[]}
 *   The places whose name holds `text`, case-insensitive, in list order, at
 *   most QUICK_LIMIT: what /home lists first.
 */
export function matchPlaces(places, text) {
  if (!text.trim()) {
    return [];
  }
  let typed = text.toLowerCase();
  return places
    .filter(place => place.name.toLowerCase().includes(typed))
    .slice(0, QUICK_LIMIT);
}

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
 * @param {string} text
 * @param {number} limit
 * @param {Set<string>} skip
 *   Addresses already listed.
 * @returns {Promise<{name: string, href: string}[]>}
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
    });
    if (found.length == limit) {
      break;
    }
  }
  return found;
}

/**
 * Lists /home's places to go in the address bar as it's typed in, before
 * anything else: Levi's places whose name holds what's typed, then the
 * browser's history, five rows in all, numbered for Ctrl/Cmd+1-9. Enter opens
 * the first, unless what's typed is a web address, which then comes first.
 * With no rows the address bar is left to Firefox, where a web address goes
 * to its site and anything else to the default engine, levihanlen.com/search.
 */
export class UrlbarProviderQuickSearch extends UrlbarProvider {
  /**
   * @type {WeakMap<UrlbarQueryContext, {name: string, href: string}[]>}
   *   The rows found for each query.
   */
  #rows = new WeakMap();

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
    QuickSearch.refreshIfStale();
    let places = matchPlaces(QuickSearch.places, text);
    let fixup = queryContext.fixupInfo;
    let typed =
      fixup?.href && !fixup.isSearch
        ? [{ name: queryContext.trimmedSearchString, href: fixup.href }]
        : [];
    let listed = new Set([...typed, ...places].map(row => row.href));
    let history = await matchHistory(text, QUICK_LIMIT - places.length, listed);
    if (!places.length && !history.length) {
      return false;
    }
    this.#rows.set(queryContext, [...typed, ...places, ...history]);
    return true;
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
            icon: lazy.UrlbarShared.getIconForUrl(row.href),
          },
        })
      );
    });
  }
}

/**
 * Keeps the list of places from levihanlen.com/api/search/quick, fetched once
 * and again every browser.custom.quickSearch.refreshMinutes while it's used,
 * so nothing is asked of the site as it's typed, and adds the address bar's
 * provider and keys.
 */
export const QuickSearch = {
  /** @type {Place[]} */
  places: [],

  /** When the places were last asked for. */
  _fetchedAt: 0,

  /** @type {?Promise<void>} */
  _fetching: null,

  _provider: null,

  _start() {
    if (this._provider) {
      return;
    }
    this._provider = new UrlbarProviderQuickSearch();
    lazy.ProvidersManager.getInstanceForSap("urlbar").registerProvider(
      this._provider
    );
    // Not while the first window is still coming up.
    lazy.setTimeout(() => this.refresh(), 5000);
  },

  refreshIfStale() {
    let refreshMs = Services.prefs.getIntPref(REFRESH_PREF, 10) * 60 * 1000;
    if (Date.now() - this._fetchedAt > refreshMs) {
      this.refresh();
    }
  },

  /**
   * Fetches the places again. A failed fetch keeps the ones there were.
   *
   * @returns {Promise<void>}
   */
  refresh() {
    this._fetchedAt = Date.now();
    this._fetching ??= this._fetch().finally(() => (this._fetching = null));
    return this._fetching;
  },

  async _fetch() {
    let password = await readPassword();
    let url = Services.prefs.getStringPref(URL_PREF, "");
    if (!password || !url) {
      return;
    }
    try {
      let response = await fetch(url, {
        headers: { [PASSWORD_HEADER]: password },
        credentials: "omit",
        cache: "no-store",
      });
      if (!response.ok) {
        console.error(`QuickSearch: ${url} answered ${response.status}`);
        return;
      }
      let { results } = await response.json();
      this.places = results
        .filter(
          place =>
            typeof place?.name == "string" && typeof place?.href == "string"
        )
        .map(({ name, href }) => ({ name, href }));
    } catch (error) {
      console.error("QuickSearch:", error);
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
