/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Levi's own sites, where a shortcut the page handles wins over the browser's.
 * A pattern has no port, so the last two cover every port.
 */
const OWN_SITES = new MatchPatternSet([
  "https://www.levihanlen.com/*",
  "https://levihanlen.com/*",
  "http://localhost/*",
  "http://127.0.0.1/*",
]);

/**
 * Whether a key press could be a shortcut the browser takes before the page
 * sees it: one with Ctrl, Alt or Meta held, or a function key. Typing is
 * left alone.
 *
 * @param {KeyboardEvent} event
 * @returns {boolean}
 */
function isShortcut(event) {
  return (
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    (event.keyCode >= event.DOM_VK_F1 && event.keyCode <= event.DOM_VK_F24)
  );
}

export const SiteKeys = {
  /**
   * @param {?nsIURI} uri
   * @returns {boolean}
   */
  isOwnSite(uri) {
    return !!uri && OWN_SITES.matches(uri);
  },

  initWindow(window) {
    // On the window, so it runs before the window's keysets do.
    window.addEventListener("keydown", this, true);
    window.addEventListener("keypress", this, true);
    // Last, after the browser's own keydown listeners.
    window.addEventListener("keydown", event => this.onKeyDownReply(event), {
      mozSystemGroup: true,
    });
  },

  /**
   * Whether a key press goes to the page before the browser.
   *
   * @param {KeyboardEvent} event
   * @returns {boolean}
   */
  isPageFirst(event) {
    let browser = event.target;
    return (
      event.isTrusted &&
      browser?.isRemoteBrowser === true &&
      isShortcut(event) &&
      this.isOwnSite(browser.currentURI)
    );
  },

  /**
   * Sends a shortcut pressed in a page on one of Levi's own sites to the page
   * first. The browser gets it back as a reply and acts on it then, unless
   * the page called preventDefault(), as it already does with the shortcuts
   * it doesn't reserve.
   *
   * @param {KeyboardEvent} event
   */
  handleEvent(event) {
    if (event.isReplyEventFromRemoteContent || !this.isPageFirst(event)) {
      return;
    }
    event.requestReplyFromRemoteContent();
    // A keyset that saw the key now would mark a reserved one as the
    // browser's own, and it would never reach the page.
    event.stopPropagation();
  },

  /**
   * On macOS the widget hands a reply nothing in the browser took to the menu
   * bar. Stock Firefox only asks for the keypress's reply, so only the
   * keypress gets there. A keydown reply getting there ran Edit > Paste on
   * Cmd+V, and the page's editor pasted again on the keypress. The keypress's
   * reply still goes to the menu bar, so a menu-only shortcut runs once.
   *
   * @param {KeyboardEvent} event
   */
  onKeyDownReply(event) {
    if (
      event.isReplyEventFromRemoteContent &&
      !event.defaultPrevented &&
      this.isPageFirst(event)
    ) {
      event.preventDefault();
    }
  },
};
