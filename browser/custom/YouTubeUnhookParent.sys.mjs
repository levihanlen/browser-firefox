/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  YouTubeUnhook: "moz-src:///browser/custom/YouTubeUnhook.sys.mjs",
});

/**
 * Starts a wait when a line is pressed. The page's process can ask for
 * nothing else: when the wait ends is YouTubeUnhook's to say.
 */
export class YouTubeUnhookParent extends JSWindowActorParent {
  receiveMessage({ name, data }) {
    let browser = this.browsingContext.top.embedderElement;
    if (name == "YouTubeUnhook:Start" && browser) {
      lazy.YouTubeUnhook.startWait(browser, data?.what, data?.videoId);
    }
  }
}
