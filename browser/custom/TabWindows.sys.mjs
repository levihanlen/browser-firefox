/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const ENABLED_PREF = "browser.custom.tabWindows.enabled";

/**
 * Every page is its own window, and Levi's desktop bar lists the windows, so
 * the browser has no tab strip (TabBarVisibility hides it). Links and the new
 * tab commands open windows (URILoadingHelper.openLinkIn and the link prefs
 * in custom-prefs.js). A tab that still ends up beside another, such as one
 * restored with a window from before, one an extension opens, or a reopened
 * closed tab, is moved to a window of its own. The window keeps the tab it
 * already had.
 */
export const TabWindows = {
  /**
   * @type {WeakMap<Window, MozTabbrowserTab>}
   *   The tab each window had when it was last checked.
   */
  _ownTabs: new WeakMap(),

  /**
   * @type {WeakSet<MozTabbrowserTab>}
   *   Tabs on their way to a window of their own.
   */
  _moving: new WeakSet(),

  get enabled() {
    return Services.prefs.getBoolPref(ENABLED_PREF, false);
  },

  initWindow(window) {
    let { document, gBrowser } = window;
    this._ownTabs.set(window, gBrowser.selectedTab);

    let pending = false;
    let scheduleSplit = () => {
      if (pending) {
        return;
      }
      pending = true;
      // A tab opens before it starts loading or is selected, so it's moved
      // once that's done.
      Services.tm.dispatchToMainThread(() => {
        pending = false;
        this.splitWindow(window);
      });
    };
    gBrowser.tabContainer.addEventListener("TabOpen", scheduleSplit);
    gBrowser.tabContainer.addEventListener("TabPinned", scheduleSplit);

    let onPrefChange = () => {
      window.TabBarVisibility.update(true);
      scheduleSplit();
    };
    Services.prefs.addObserver(ENABLED_PREF, onPrefChange);
    window.addEventListener(
      "unload",
      () => Services.prefs.removeObserver(ENABLED_PREF, onPrefChange),
      { once: true }
    );

    // Open Link in New Window does what Open Link in New Tab would.
    let contextMenu = document.getElementById("contentAreaContextMenu");
    contextMenu.addEventListener("popupshowing", event => {
      if (event.target == contextMenu && this.enabled) {
        document.getElementById("context-openlinkintab").hidden = true;
      }
    });

    scheduleSplit();
  },

  /**
   * Moves every tab in `window` but its own to a window of its own. Its own
   * is the one it had last time, or if that's gone, such as when session
   * restore replaced it, the selected one.
   *
   * @param {Window} window
   */
  splitWindow(window) {
    if (!this.enabled || window.closed) {
      return;
    }
    let { gBrowser } = window;
    let tabs = gBrowser.tabs.filter(
      tab => !tab.closing && !this._moving.has(tab)
    );
    // Ctrl+W doesn't close a pinned tab, and a pinned tab opens links to
    // other sites in new tabs.
    for (let tab of tabs) {
      if (tab.pinned) {
        gBrowser.unpinTab(tab);
      }
    }
    let own = [this._ownTabs.get(window), gBrowser.selectedTab, tabs[0]].find(
      tab => tabs.includes(tab)
    );
    if (!own) {
      return;
    }
    this._ownTabs.set(window, own);
    if (tabs.length < 2) {
      return;
    }
    // A tab in a split view would take the other one with it.
    for (let splitView of gBrowser.splitViews) {
      splitView.unsplitTabs();
    }
    for (let tab of tabs) {
      if (tab != own) {
        this._moving.add(tab);
        gBrowser.replaceTabWithWindow(tab);
      }
    }
  },
};
