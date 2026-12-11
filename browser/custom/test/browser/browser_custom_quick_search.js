/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { QuickSearch, askURL, matchPlaces } = ChromeUtils.importESModule(
  "moz-src:///browser/custom/QuickSearch.sys.mjs"
);
const { PlacesTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/PlacesTestUtils.sys.mjs"
);
const { UrlbarTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/UrlbarTestUtils.sys.mjs"
);

const TEST_DIR = "https://example.com/browser/browser/custom/test/browser/";
const ENDPOINT = `${TEST_DIR}file_quick_search.sjs`;
const PAGE = `${TEST_DIR}file_search_page.html`;
const HISTORY_URL = `${PAGE}?gym-history`;

async function type(value) {
  await UrlbarTestUtils.promiseAutocompleteResultPopup({
    window,
    value,
    waitForFocus: SimpleTest.waitForFocus,
  });
  let rows = [];
  for (let i = 0; i < UrlbarTestUtils.getResultCount(window); i++) {
    rows.push(await UrlbarTestUtils.getDetailsOfResultAt(window, i));
  }
  return rows;
}

async function closeView() {
  await UrlbarTestUtils.promisePopupClose(window);
  gURLBar.handleRevert();
}

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.custom.gatekeeper.enabled", false],
      ["browser.custom.quickSearch.url", ENDPOINT],
      ["browser.custom.quickSearch.password", "test-password"],
    ],
  });
  await PlacesUtils.history.clear();
  await PlacesTestUtils.addVisits({ uri: HISTORY_URL, title: "gym log" });
  await QuickSearch.refresh();
  registerCleanupFunction(async () => {
    await PlacesUtils.history.clear();
    QuickSearch.places = [];
  });
});

add_task(function test_places_fetched() {
  Assert.deepEqual(
    QuickSearch.places.map(place => place.name),
    ["gym", "Gymnastics", "notes"],
    "Every place, in the site's order"
  );
});

add_task(async function test_wrong_password_keeps_places() {
  await SpecialPowers.pushPrefEnv({
    set: [["browser.custom.quickSearch.password", "wrong"]],
  });
  await QuickSearch.refresh();
  Assert.equal(QuickSearch.places.length, 3, "A 401 keeps the old places");
  await SpecialPowers.popPrefEnv();
});

add_task(async function test_password_file() {
  let file = PathUtils.join(PathUtils.tempDir, "lh-quick-search-password");
  await IOUtils.writeUTF8(file, "test-password\n");
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.custom.quickSearch.password", ""],
      ["browser.custom.quickSearch.passwordFile", file],
    ],
  });
  QuickSearch.places = [];
  await QuickSearch.refresh();
  Assert.equal(QuickSearch.places.length, 3, "Read the password from a file");
  await SpecialPowers.popPrefEnv();
  await IOUtils.remove(file);
});

add_task(function test_match_places() {
  let places = [
    { name: "Gym", href: "a" },
    { name: "notes", href: "b" },
    { name: "gymnastics", href: "c" },
  ];
  Assert.deepEqual(
    matchPlaces(places, "GY").map(p => p.href),
    ["a", "c"],
    "Case-insensitive, in list order"
  );
  Assert.deepEqual(matchPlaces(places, "  "), [], "Nothing for blank text");
  Assert.equal(
    askURL(" what's up? "),
    "https://example.com/home?ask=what%27s+up%3F"
  );
});

add_task(async function test_rows_places_then_history() {
  let rows = await type("gym");
  Assert.deepEqual(
    rows.map(row => row.url),
    [`${PAGE}?gym`, `${PAGE}?gymnastics`, HISTORY_URL],
    "Places first, then history"
  );
  Assert.deepEqual(
    rows.map(row => row.title),
    ["1. gym", "2. Gymnastics", "3. gym log"],
    "Numbered for Ctrl/Cmd+1-9"
  );
  Assert.ok(rows[0].heuristic, "Enter opens the first row");
  await closeView();
});

add_task(async function test_enter_opens_first_row() {
  await BrowserTestUtils.withNewTab("about:blank", async browser => {
    await type("gym");
    let loaded = BrowserTestUtils.browserLoaded(browser, false, `${PAGE}?gym`);
    EventUtils.synthesizeKey("KEY_Enter");
    await loaded;
  });
});

add_task(async function test_accel_digit_opens_row() {
  await BrowserTestUtils.withNewTab("about:blank", async browser => {
    await type("gym");
    let loaded = BrowserTestUtils.browserLoaded(
      browser,
      false,
      `${PAGE}?gymnastics`
    );
    EventUtils.synthesizeKey("2", { accelKey: true });
    await loaded;
    Assert.equal(gBrowser.tabs.length, 2, "Opened in the same tab");
  });
});

add_task(async function test_accel_enter_asks() {
  await BrowserTestUtils.withNewTab("about:blank", async browser => {
    await type("how far did I run");
    let url = "https://example.com/home?ask=how+far+did+I+run";
    let loaded = BrowserTestUtils.browserLoaded(browser, false, url);
    EventUtils.synthesizeKey("KEY_Enter", { accelKey: true });
    await loaded;
    Assert.equal(gURLBar.value, "example.com/home?ask=how+far+did+I+run");
  });
});

add_task(async function test_typed_address_comes_first() {
  let typed = `${PAGE}?gym`;
  let rows = await type(typed);
  Assert.equal(rows[0].url, typed, "The typed address is the first row");
  Assert.ok(rows[0].heuristic, "Enter goes to the typed address");
  Assert.ok(
    rows.slice(1).every(row => row.url != typed),
    "It isn't listed twice"
  );
  await closeView();
});

add_task(async function test_no_rows_leaves_firefox() {
  let rows = await type("zzqx nothing matches");
  Assert.notEqual(
    rows[0].result.providerName,
    "CustomQuickSearch",
    "Without rows, Firefox's own heuristic"
  );
  Assert.equal(rows[0].type, UrlbarShared.RESULT_TYPE.SEARCH, "A search");
  await closeView();

  rows = await type("example.org/nothing-here");
  Assert.notEqual(rows[0].result.providerName, "CustomQuickSearch");
  Assert.equal(rows[0].type, UrlbarShared.RESULT_TYPE.URL, "A web address");
  await closeView();
});
