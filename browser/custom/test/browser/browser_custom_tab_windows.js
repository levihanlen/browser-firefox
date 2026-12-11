/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

/* eslint-disable sdl/no-insecure-url */

const TEST_DIR = "browser/browser/custom/test/browser";
const PAGE = `http://mochi.test:8888/${TEST_DIR}/file_tab_windows.html`;
const SEARCH_PAGE = `https://example.com/${TEST_DIR}/file_search_page.html`;

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.custom.tabWindows.enabled", true],
      // It would cover the test pages.
      ["browser.custom.gatekeeper.enabled", false],
      // A new window would open levihanlen.com, which tests can't reach.
      ["browser.custom.newTabURL", "about:blank"],
    ],
  });
  // Set by the sidebar once it sees a pinned tab, as the restored one is.
  registerCleanupFunction(() =>
    Services.prefs.clearUserPref(
      "sidebar.verticalTabs.dragToPinPromo.dismissed"
    )
  );
});

/**
 * Runs `action` and returns the window it opens, once that window shows
 * `url`.
 *
 * @param {string} url
 * @param {Function} action
 * @returns {Promise<Window>}
 */
async function windowOpenedBy(url, action) {
  let opened = BrowserTestUtils.waitForNewWindow();
  await action();
  let win = await opened;
  await TestUtils.waitForCondition(
    () => win.gBrowser.selectedBrowser.currentURI.spec == url,
    `Waiting for ${url} in the new window`
  );
  Assert.equal(win.gBrowser.tabs.length, 1, "The new window has one tab");
  return win;
}

/**
 * Opens a window showing the test page.
 *
 * @returns {Promise<Window>}
 */
async function openPageWindow() {
  let win = await BrowserTestUtils.openNewBrowserWindow();
  let browser = win.gBrowser.selectedBrowser;
  let loaded = BrowserTestUtils.browserLoaded(browser, false, PAGE);
  BrowserTestUtils.startLoadingURIString(browser, PAGE);
  await loaded;
  return win;
}

/**
 * @param {Window} win
 * @returns {function(): number}
 *   The number of tabs opened in `win` since.
 */
function countTabsOpened(win) {
  let count = 0;
  win.gBrowser.tabContainer.addEventListener("TabOpen", () => count++);
  return () => count;
}

function assertStillShowsPage(win) {
  Assert.equal(win.gBrowser.tabs.length, 1, "The window still has one tab");
  Assert.equal(
    win.gBrowser.selectedBrowser.currentURI.spec,
    PAGE,
    "The window still shows its page"
  );
}

add_task(function test_default_prefs() {
  let defaults = Services.prefs.getDefaultBranch("");
  Assert.ok(defaults.getBoolPref("browser.custom.tabWindows.enabled"));
  Assert.equal(defaults.getIntPref("browser.link.open_newwindow"), 2);
  Assert.equal(
    defaults.getIntPref("browser.link.open_newwindow.override.external"),
    2
  );
  Assert.ok(!defaults.getBoolPref("browser.custom.tabNumberHints.enabled"));
  for (let name of [
    "browser.tabs.groups.enabled",
    "sidebar.verticalTabs",
    "browser.tabs.splitView.enabled",
  ]) {
    Assert.ok(!Services.prefs.getBoolPref(name), `${name} is off`);
    Assert.ok(Services.prefs.prefIsLocked(name), `${name} is locked`);
  }
});

add_task(async function test_no_tab_strip() {
  let tabsToolbar = document.getElementById("TabsToolbar");
  Assert.ok(tabsToolbar.collapsed, "The tab strip is hidden");
  await SpecialPowers.pushPrefEnv({
    set: [["browser.custom.tabWindows.enabled", false]],
  });
  Assert.ok(!tabsToolbar.collapsed, "It's back when tabs are");
  await SpecialPowers.popPrefEnv();
  Assert.ok(tabsToolbar.collapsed, "And hidden again");
});

add_task(async function test_new_tab_opens_a_window() {
  await SimpleTest.promiseFocus(window);
  let tabsOpened = countTabsOpened(window);
  let win = await windowOpenedBy("about:blank", () =>
    EventUtils.synthesizeKey("t", { accelKey: true })
  );
  Assert.equal(tabsOpened(), 0, "No tab opened here, even for a moment");
  await BrowserTestUtils.closeWindow(win);
});

add_task(async function test_new_window_focuses_the_page() {
  await SpecialPowers.pushPrefEnv({
    set: [["browser.custom.newTabURL", SEARCH_PAGE]],
  });
  let win = await windowOpenedBy(SEARCH_PAGE, () => BrowserCommands.openTab());
  let browser = win.gBrowser.selectedBrowser;
  await TestUtils.waitForCondition(
    () => win.document.activeElement == browser,
    "Waiting for the page to take focus from the address bar"
  );
  let focusedId = await SpecialPowers.spawn(
    browser,
    [],
    () => content.document.activeElement.id
  );
  Assert.equal(focusedId, "search", "The page's search box is focused");
  await BrowserTestUtils.closeWindow(win);
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_private_windows_open_private_windows() {
  let privateWin = await BrowserTestUtils.openNewBrowserWindow({
    private: true,
  });
  let win = await windowOpenedBy("about:blank", () =>
    privateWin.BrowserCommands.openTab()
  );
  Assert.ok(PrivateBrowsingUtils.isWindowPrivate(win), "It's private too");
  await BrowserTestUtils.closeWindow(win);
  await BrowserTestUtils.closeWindow(privateWin);
});

add_task(async function test_links_open_windows() {
  let win = await openPageWindow();
  let browser = win.gBrowser.selectedBrowser;
  let tabsOpened = countTabsOpened(win);
  for (let [selector, event, url] of [
    ["#link", { accelKey: true }, `${PAGE}?link`],
    ["#link", { button: 1 }, `${PAGE}?link`],
    ["#blank", {}, `${PAGE}?blank`],
    ["#open", {}, `${PAGE}?open`],
  ]) {
    let linked = await windowOpenedBy(url, () =>
      BrowserTestUtils.synthesizeMouseAtCenter(selector, event, browser)
    );
    assertStillShowsPage(win);
    await BrowserTestUtils.closeWindow(linked);
  }
  Assert.equal(tabsOpened(), 0, "No tab opened beside the page");
  await BrowserTestUtils.closeWindow(win);
});

add_task(async function test_links_from_other_apps_open_windows() {
  let url = `${PAGE}?external`;
  for (let [handler, args] of [
    // An address on its own, as xdg-open passes it.
    ["@mozilla.org/browser/final-clh;1", [url]],
    ["@mozilla.org/browser/clh;1", ["-new-tab", url]],
  ]) {
    let win = await windowOpenedBy(url, () =>
      Cc[handler]
        .getService(Ci.nsICommandLineHandler)
        .handle(
          Cu.createCommandLine(args, null, Ci.nsICommandLine.STATE_REMOTE_AUTO)
        )
    );
    Assert.equal(gBrowser.tabs.length, 1, `${args} opened no tab here`);
    await BrowserTestUtils.closeWindow(win);
  }
});

add_task(async function test_context_menu_has_no_new_tab() {
  let win = await openPageWindow();
  let menu = win.document.getElementById("contentAreaContextMenu");
  let shown = BrowserTestUtils.waitForPopupEvent(menu, "shown");
  await BrowserTestUtils.synthesizeMouseAtCenter(
    "#link",
    { type: "contextmenu", button: 2 },
    win.gBrowser.selectedBrowser
  );
  await shown;
  let item = id => win.document.getElementById(id);
  Assert.ok(item("context-openlinkintab").hidden, "No Open Link in New Tab");
  Assert.ok(!item("context-openlink").hidden, "Open Link in New Window");
  let hidden = BrowserTestUtils.waitForPopupEvent(menu, "hidden");
  menu.hidePopup();
  await hidden;
  await BrowserTestUtils.closeWindow(win);
});

add_task(async function test_other_tabs_move_to_their_own_window() {
  let win = await openPageWindow();
  let tab = win.gBrowser.selectedTab;
  let moved = await windowOpenedBy(`${PAGE}?tab`, () =>
    win.gBrowser.addTrustedTab(`${PAGE}?tab`, { inBackground: false })
  );
  assertStillShowsPage(win);
  Assert.equal(win.gBrowser.selectedTab, tab, "The window kept its own tab");
  await BrowserTestUtils.closeWindow(moved);
  await BrowserTestUtils.closeWindow(win);
});

add_task(async function test_restored_windows_are_split() {
  let win = await BrowserTestUtils.openNewBrowserWindow();
  let entry = name => ({
    entries: [
      {
        url: `${PAGE}?${name}`,
        triggeringPrincipal_base64: E10SUtils.SERIALIZED_SYSTEMPRINCIPAL,
      },
    ],
  });
  let before = new Set(BrowserWindowTracker.orderedWindows);
  let newWindows = () =>
    BrowserWindowTracker.orderedWindows.filter(w => !before.has(w));
  let urlsIn = windows =>
    windows.map(w => w.gBrowser.selectedBrowser.currentURI.spec).sort();

  SessionStore.setWindowState(
    win,
    {
      windows: [
        {
          tabs: [{ ...entry("a"), pinned: true }, entry("b"), entry("c")],
          selected: 2,
        },
      ],
    },
    true
  );
  await TestUtils.waitForCondition(
    () =>
      JSON.stringify(urlsIn(newWindows())) ==
        JSON.stringify([`${PAGE}?a`, `${PAGE}?c`]) &&
      urlsIn([win])[0] == `${PAGE}?b`,
    "Waiting for the other tabs to open in windows of their own"
  );

  Assert.equal(win.gBrowser.tabs.length, 1, "The window has one tab");
  Assert.equal(
    win.gBrowser.selectedBrowser.currentURI.spec,
    `${PAGE}?b`,
    "The window kept its selected tab"
  );
  for (let other of [win, ...newWindows()]) {
    Assert.equal(other.gBrowser.tabs.length, 1, "Each window has one tab");
    Assert.ok(!other.gBrowser.selectedTab.pinned, "No tab is pinned");
    await BrowserTestUtils.closeWindow(other);
  }
});

add_task(async function test_close_closes_the_window() {
  let win = await BrowserTestUtils.openNewBrowserWindow();
  let closed = BrowserTestUtils.domWindowClosed(win);
  EventUtils.synthesizeKey("w", { accelKey: true }, win);
  await closed;
  Assert.ok(win.closed, "Ctrl+W closed the window");
});
