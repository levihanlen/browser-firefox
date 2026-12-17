/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

/**
 * Everything hidden on YouTube, in one place, since YouTube changes its markup.
 * Element names YouTube has kept for years come first; a selector that matches
 * nothing hides nothing, and the page works as before. Each list becomes a
 * user style sheet in the page (YouTubeUnhookChild), which the page can't see
 * or remove.
 */
export const SELECTORS = {
  // Hidden until waited for, on one video at a time.
  comments: [
    // The comments under a video.
    "ytd-watch-flexy ytd-comments#comments",
    // The comments panel some layouts open beside the video.
    'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-comments-section"]',
  ],
  recommendations: [
    // The videos beside a video, or under it in a narrow window. A playlist's
    // own panel (ytd-playlist-panel-renderer) and live chat are elsewhere.
    "ytd-watch-flexy ytd-watch-next-secondary-results-renderer",
  ],
  // Never shown.
  always: [
    // The home feed: youtube.com/ is just the search box.
    'ytd-browse[page-subtype="home"]',
    // Shorts shelves on home, subscriptions, search results and channels.
    "ytd-reel-shelf-renderer",
    "ytd-rich-shelf-renderer[is-shorts]",
    "ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts])",
    "grid-shelf-view-model:has(ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2)",
    "ytm-shorts-lockup-view-model",
    "ytm-shorts-lockup-view-model-v2",
    // A single short in a list of videos.
    ':is(ytd-video-renderer, ytd-rich-item-renderer, ytd-grid-video-renderer, yt-lockup-view-model):has(a[href^="/shorts/"])',
    // The Shorts entry in the sidebar, wide and narrow.
    ':is(ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer):has(a[title="Shorts"], a[href="/shorts/"])',
    // A channel's Shorts tab.
    'yt-tab-shape[tab-title="Shorts"]',
    // The Shorts player, for the moment a /shorts/ address takes to become a
    // normal video.
    "ytd-shorts",
    // The end of a video: the wall of videos, the cards over its last
    // seconds and the up next countdown.
    ".html5-endscreen",
    ".ytp-endscreen-content",
    ".ytp-ce-element",
    ".ytp-autonav-endscreen-countdown-overlay",
    // The autoplay switch in the player, which is kept off (AUTOPLAY_ON).
    ".ytp-button:has(.ytp-autonav-toggle-button)",
    // More videos under a full-screen video, and the hint to scroll to them.
    ".ytp-fullscreen-grid",
    ".ytp-fullerscreen-edu-button",
  ],
  // Hidden on videos that aren't in a playlist: the player's next button,
  // which would play the first recommendation.
  outsidePlaylist: [".ytp-next-button"],
};

/**
 * Where each line goes: just before the element it stands in for.
 */
export const LINE_BEFORE = {
  comments: "ytd-watch-flexy ytd-comments#comments",
  recommendations: "ytd-watch-flexy ytd-watch-next-secondary-results-renderer",
};

/**
 * The player's autoplay switch while it's on. YouTubeUnhookChild switches it
 * off whenever a video plays.
 */
export const AUTOPLAY_ON = '.ytp-autonav-toggle-button[aria-checked="true"]';

/** What can be waited for, each on its own. */
export const WAITABLE = ["comments", "recommendations"];

const HOSTS = ["www.youtube.com", "youtube.com"];
const VIDEO_ID = /^[\w-]{6,20}$/;

/**
 * The video a YouTube address shows.
 *
 * @param {?(nsIURI|URL|string)} url
 * @returns {?string}
 *   The id in www.youtube.com/watch?v=<id>, or null for anything else.
 */
export function videoIdFor(url) {
  let parsed = url && URL.parse(url.spec ?? String(url));
  if (
    !parsed ||
    parsed.protocol != "https:" ||
    !HOSTS.includes(parsed.hostname) ||
    parsed.pathname != "/watch"
  ) {
    return null;
  }
  let id = parsed.searchParams.get("v");
  return id && VIDEO_ID.test(id) ? id : null;
}

/**
 * Where a YouTube address goes instead: a short opens as a normal video and
 * the Shorts feed as the home page, so there's no feed to swipe, and the phone
 * site as the desktop one, where the same things are hidden.
 *
 * @param {string} url
 * @returns {?string}
 *   The address to load instead, or null to load `url`.
 */
export function redirectFor(url) {
  let parsed = URL.parse(url);
  if (!parsed || !["http:", "https:"].includes(parsed.protocol)) {
    return null;
  }
  let host = parsed.hostname;
  if (host != "m.youtube.com" && !HOSTS.includes(host)) {
    return null;
  }
  let short = parsed.pathname.match(/^\/shorts\/([\w-]{6,20})\/?$/);
  if (short) {
    let watch = new URL("https://www.youtube.com/watch");
    watch.searchParams.set("v", short[1]);
    return watch.href;
  }
  // The Shorts feed itself.
  if (/^\/shorts\/?$/.test(parsed.pathname)) {
    return "https://www.youtube.com/";
  }
  if (host == "m.youtube.com") {
    parsed.protocol = "https:";
    parsed.hostname = "www.youtube.com";
    return parsed.href;
  }
  return null;
}

/**
 * @typedef {object} Wait
 * @property {"hidden"|"waiting"|"shown"} state
 *   Hidden until its line is pressed, then waiting, then shown.
 * @property {number} spentMs
 *   Time already watched, from the wall clock, up to `since`.
 * @property {?number} since
 *   When the current stretch of watching started, or null while it's paused.
 * @property {?number} timer
 *   Fires when the wait would end, while it's counting.
 */

/**
 * Hides what hooks you on YouTube: comments, recommendations, the home feed,
 * shorts and autoplay. Comments and recommendations each come back after a
 * wait, for one video only. The wait only counts while the tab is in view, is
 * measured on the wall clock, and lives here, in the browser, so the page
 * can't end it early. Leaving the video cancels it, and the next video, or
 * the same one reloaded or come back to, starts hidden again.
 */
export const YouTubeUnhook = {
  waitMs: 2 * 60 * 1000,

  /** The wall clock. Tests replace it. */
  now: () => Date.now(),

  /**
   * @type {Map<number, {videoId: string, waits: {[what: string]: Wait}}>}
   *   The video each tab is on, by browserId, which stays with a tab moved to
   *   another window.
   */
  _pages: new Map(),

  _asleep: false,

  init() {
    ChromeUtils.registerWindowActor("YouTubeUnhook", {
      parent: {
        esModuleURI: "moz-src:///browser/custom/YouTubeUnhookParent.sys.mjs",
      },
      child: {
        esModuleURI: "moz-src:///browser/custom/YouTubeUnhookChild.sys.mjs",
        events: {
          DOMDocElementInserted: { capture: true },
          pageshow: {},
          playing: { capture: true },
          timeupdate: { capture: true },
        },
      },
      matches: ["https://www.youtube.com/*", "https://youtube.com/*"],
      messageManagerGroups: ["browsers"],
      // The page's process can only ask to start a wait, never end one.
      safeForUntrustedWebProcess: true,
    });
    Services.obs.addObserver(this, "http-on-modify-request");
    Services.obs.addObserver(this, "sleep_notification");
    Services.obs.addObserver(this, "wake_notification");
  },

  initWindow(window) {
    window.gBrowser.addTabsProgressListener({
      onLocationChange: (browser, webProgress, request, location, flags) => {
        if (webProgress.isTopLevel) {
          this.onLocationChange(
            browser,
            location,
            !!(flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT)
          );
        }
      },
    });
    // Focus moves after these events, so the update waits for it.
    let update = () => Services.tm.dispatchToMainThread(() => this.updateAll());
    for (let type of ["activate", "deactivate", "sizemodechange"]) {
      window.addEventListener(type, update);
    }
    window.document.addEventListener("visibilitychange", update);
    window.gBrowser.tabContainer.addEventListener("TabSelect", update);
  },

  observe(subject, topic) {
    switch (topic) {
      case "http-on-modify-request":
        this._redirect(subject);
        break;
      case "sleep_notification":
        this._asleep = true;
        this.updateAll();
        break;
      case "wake_notification":
        this._asleep = false;
        this.updateAll();
        break;
    }
  },

  _redirect(subject) {
    let channel = subject.QueryInterface(Ci.nsIHttpChannel);
    if (
      channel.loadInfo.externalContentPolicyType !=
        Ci.nsIContentPolicy.TYPE_DOCUMENT ||
      !channel.URI.host.endsWith("youtube.com")
    ) {
      return;
    }
    let target = redirectFor(channel.URI.spec);
    if (target) {
      channel.redirectTo(Services.io.newURI(target));
    }
  },

  /**
   * Starts every tab on a new video hidden, and cancels its waits. A move to
   * another part of the same video's address, such as a time, keeps them.
   *
   * @param {MozBrowser} browser
   * @param {?nsIURI} uri
   * @param {boolean} sameDocument
   *   Whether the page changed its own address, as YouTube does between
   *   videos, rather than a new page loading, as on a reload.
   */
  onLocationChange(browser, uri, sameDocument) {
    let id = browser.browserId;
    let videoId = videoIdFor(uri);
    let page = this._pages.get(id);
    if (page && sameDocument && page.videoId == videoId) {
      return;
    }
    if (page) {
      this._cancel(page);
      this._pages.delete(id);
    }
    if (videoId) {
      page = { videoId, waits: {} };
      for (let what of WAITABLE) {
        page.waits[what] = { state: "hidden", spentMs: 0, since: null };
      }
      this._pages.set(id, page);
      this._send(browser, page);
    }
  },

  /**
   * Starts the wait for `what` on the video in `browser`.
   *
   * @param {MozBrowser} browser
   * @param {string} what
   *   One of WAITABLE.
   * @param {string} videoId
   *   The video the line was pressed on, which must still be the tab's.
   */
  startWait(browser, what, videoId) {
    let page = this._pages.get(browser.browserId);
    let wait = page?.waits[what];
    if (!wait || page.videoId != videoId || wait.state != "hidden") {
      return;
    }
    wait.state = "waiting";
    this._update(browser, page);
  },

  /**
   * @param {MozBrowser} browser
   * @returns {?{videoId: string, waits: {[what: string]: {state: string, remainingMs: number, counting: boolean}}}}
   */
  stateFor(browser) {
    let page = this._pages.get(browser.browserId);
    if (!page) {
      return null;
    }
    let now = this.now();
    let waits = {};
    for (let [what, wait] of Object.entries(page.waits)) {
      waits[what] = {
        state: wait.state,
        remainingMs: this._remaining(wait, now),
        counting: wait.since != null,
      };
    }
    return { videoId: page.videoId, waits };
  },

  /**
   * Whether `browser` is being looked at: the selected tab, in the focused
   * window, which isn't minimized.
   *
   * @param {MozBrowser} browser
   * @returns {boolean}
   */
  isWatched(browser) {
    let window = browser.documentGlobal;
    return (
      !this._asleep &&
      !!window &&
      browser.isConnected &&
      window.gBrowser?.selectedBrowser == browser &&
      Services.focus.activeWindow == window &&
      window.windowState != window.STATE_MINIMIZED &&
      !window.document.hidden
    );
  },

  updateAll() {
    for (let [id, page] of this._pages) {
      let browser =
        BrowsingContext.getCurrentTopByBrowserId(id)?.embedderElement;
      if (browser) {
        this._update(browser, page);
      } else {
        this._cancel(page);
        this._pages.delete(id);
      }
    }
  },

  _remaining(wait, now) {
    let watching = wait.since == null ? 0 : Math.max(0, now - wait.since);
    return Math.max(0, this.waitMs - wait.spentMs - watching);
  },

  /**
   * Adds the time watched so far to each wait, shows what's been waited out,
   * and carries on counting the rest only if `browser` is being looked at.
   *
   * @param {MozBrowser} browser
   * @param {{videoId: string, waits: {[what: string]: Wait}}} page
   */
  _update(browser, page) {
    let now = this.now();
    let watched = this.isWatched(browser);
    for (let wait of Object.values(page.waits)) {
      if (wait.state != "waiting") {
        continue;
      }
      lazy.clearTimeout(wait.timer);
      wait.spentMs = this.waitMs - this._remaining(wait, now);
      wait.since = null;
      if (wait.spentMs >= this.waitMs) {
        wait.state = "shown";
      } else if (watched) {
        wait.since = now;
        let id = browser.browserId;
        wait.timer = lazy.setTimeout(() => {
          let current = BrowsingContext.getCurrentTopByBrowserId(id);
          if (current?.embedderElement && this._pages.get(id) == page) {
            this._update(current.embedderElement, page);
          }
        }, this.waitMs - wait.spentMs);
      }
    }
    this._send(browser, page);
  },

  _cancel(page) {
    for (let wait of Object.values(page.waits)) {
      lazy.clearTimeout(wait.timer);
    }
  },

  /**
   * Tells the page what to show and what each line says.
   *
   * @param {MozBrowser} browser
   * @param {{videoId: string, waits: {[what: string]: Wait}}} page
   */
  _send(browser, page) {
    let actor;
    try {
      actor =
        browser.browsingContext?.currentWindowGlobal?.getActor("YouTubeUnhook");
    } catch {
      // Not a YouTube page yet.
      return;
    }
    let now = this.now();
    let waits = {};
    for (let [what, wait] of Object.entries(page.waits)) {
      let remainingMs = this._remaining(wait, now);
      waits[what] = {
        state: wait.state,
        remainingMs,
        endsAt: wait.since == null ? null : Date.now() + remainingMs,
      };
    }
    actor?.sendAsyncMessage("YouTubeUnhook:State", {
      videoId: page.videoId,
      waitMs: this.waitMs,
      waits,
    });
  },
};
