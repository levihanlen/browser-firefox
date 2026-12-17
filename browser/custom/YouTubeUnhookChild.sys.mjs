/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  AUTOPLAY_ON,
  LINE_BEFORE,
  SELECTORS,
  WAITABLE,
  YouTubeUnhook,
  redirectFor,
  videoIdFor,
} from "moz-src:///browser/custom/YouTubeUnhook.sys.mjs";

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  clearInterval: "resource://gre/modules/Timer.sys.mjs",
  setInterval: "resource://gre/modules/Timer.sys.mjs",
});

const LINE_SHEET = "chrome://browser/content/custom/youtube-unhook.css";

// A rule each, so a selector this engine can't read only loses its own.
const SHEETS = Object.fromEntries(
  Object.entries(SELECTORS).map(([name, selectors]) => [
    name,
    "data:text/css," +
      encodeURIComponent(
        selectors.map(s => `${s} { display: none !important; }`).join("\n")
      ),
  ])
);

function formatWait(ms) {
  let seconds = Math.round(ms / 1000);
  return seconds % 60 == 0 ? `${seconds / 60} min` : `${seconds} s`;
}

function formatCountdown(ms) {
  let seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Hides what YouTubeUnhook hides with user style sheets, added before the
 * page is first drawn, and puts a line where comments and recommendations
 * would be. Pressing a line asks YouTubeUnhookParent to start its wait; what
 * the line says, and when its sheet comes off, is YouTubeUnhook's to say.
 */
export class YouTubeUnhookChild extends JSWindowActorChild {
  constructor() {
    super();
    this.videoId = null;
    this.waitMs = YouTubeUnhook.waitMs;
    /** @type {{[what: string]: {state: string, remainingMs: number, endsAt: ?number}}} */
    this.waits = {};
    this.lines = {};
    this.sheets = new Set();
    this.ticker = null;
    this.started = false;
  }

  handleEvent(event) {
    switch (event.type) {
      case "DOMDocElementInserted":
        this.start();
        break;
      case "pageshow":
        // A page come back to from the back-forward cache starts hidden too.
        if (event.persisted) {
          this.videoId = null;
          this.onLocation();
        }
        break;
      // The player draws its switch some time after the video starts, and
      // turns it back on for every page.
      case "playing":
      case "timeupdate":
        this.document.querySelector(AUTOPLAY_ON)?.closest("button")?.click();
        break;
    }
  }

  start() {
    if (this.started || this.redirect()) {
      return;
    }
    this.started = true;
    this.setSheet(LINE_SHEET, true);
    this.setSheet(SHEETS.always, true);
    this.onLocation();
    // YouTube moves between videos without loading a page, so its address
    // changes are followed here, as they happen, before anything is drawn.
    this.progressListener = {
      onLocationChange: webProgress => {
        if (webProgress.isTopLevel) {
          this.onLocation();
        }
      },
      QueryInterface: ChromeUtils.generateQI([
        "nsIWebProgressListener",
        "nsISupportsWeakReference",
      ]),
    };
    this.webProgress = this.docShell
      .QueryInterface(Ci.nsIInterfaceRequestor)
      .getInterface(Ci.nsIWebProgress);
    this.webProgress.addProgressListener(
      this.progressListener,
      Ci.nsIWebProgress.NOTIFY_LOCATION
    );
    this.observer = new this.contentWindow.MutationObserver(() =>
      this.placeLines()
    );
    this.observer.observe(this.document, { childList: true, subtree: true });
  }

  didDestroy() {
    this.webProgress?.removeProgressListener(this.progressListener);
    this.observer?.disconnect();
    lazy.clearInterval(this.ticker);
  }

  redirect() {
    let target = redirectFor(this.document.documentURI);
    if (target) {
      this.contentWindow.location.replace(target);
    }
    return !!target;
  }

  onLocation() {
    if (this.redirect()) {
      return;
    }
    let url = this.document.documentURI;
    let videoId = videoIdFor(url);
    this.setSheet(
      SHEETS.outsidePlaylist,
      !URL.parse(url)?.searchParams.has("list")
    );
    if (videoId != this.videoId) {
      this.videoId = videoId;
      this.waits = {};
    }
    this.render();
  }

  receiveMessage({ name, data }) {
    if (name != "YouTubeUnhook:State" || data.videoId != this.videoId) {
      return;
    }
    this.waitMs = data.waitMs;
    this.waits = data.waits;
    this.render();
  }

  setSheet(url, on) {
    if (on == this.sheets.has(url)) {
      return;
    }
    let { windowUtils } = this.contentWindow;
    if (on) {
      windowUtils.loadSheetUsingURIString(url, windowUtils.USER_SHEET);
      this.sheets.add(url);
    } else {
      windowUtils.removeSheetUsingURIString(url, windowUtils.USER_SHEET);
      this.sheets.delete(url);
    }
  }

  stateOf(what) {
    return (this.videoId && this.waits[what]?.state) || "hidden";
  }

  render() {
    for (let what of WAITABLE) {
      this.setSheet(SHEETS[what], this.stateOf(what) != "shown");
      this.writeLine(what);
    }
    this.placeLines();
    let counting = WAITABLE.some(what => this.waits[what]?.endsAt);
    if (counting && !this.ticker) {
      this.ticker = lazy.setInterval(() => {
        for (let what of WAITABLE) {
          if (this.waits[what]?.endsAt) {
            this.writeLine(what);
          }
        }
      }, 250);
    } else if (!counting && this.ticker) {
      lazy.clearInterval(this.ticker);
      this.ticker = null;
    }
  }

  writeLine(what) {
    let document = this.document;
    let line = (this.lines[what] ??= document.createElement("lh-unhook"));
    line.dataset.what = what;
    let wait = this.waits[what];
    let state = this.stateOf(what);
    if (state == "hidden") {
      let label = `show in ${formatWait(this.waitMs)}`;
      let button = line.querySelector("button");
      if (button?.textContent == label) {
        return;
      }
      button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", event => {
        if (event.isTrusted && this.videoId) {
          this.sendAsyncMessage("YouTubeUnhook:Start", {
            what,
            videoId: this.videoId,
          });
        }
      });
      line.replaceChildren(`${what} hidden ·`, button);
    } else if (state == "waiting") {
      let remaining = wait.endsAt
        ? Math.max(0, wait.endsAt - Date.now())
        : wait.remainingMs;
      let text = `${what} hidden · showing in ${formatCountdown(remaining)}`;
      if (!wait.endsAt) {
        text += " · paused";
      }
      if (line.textContent != text) {
        line.textContent = text;
      }
    }
  }

  placeLines() {
    for (let what of WAITABLE) {
      let line = this.lines[what];
      if (!line) {
        continue;
      }
      let anchor =
        this.stateOf(what) != "shown" &&
        this.videoId &&
        this.document.querySelector(LINE_BEFORE[what]);
      if (!anchor) {
        if (line.isConnected) {
          line.remove();
        }
      } else if (line.nextElementSibling != anchor) {
        anchor.before(line);
      }
    }
  }
}
