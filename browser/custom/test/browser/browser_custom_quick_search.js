/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { DEBOUNCE_MS, QuickSearch, askURL } = ChromeUtils.importESModule(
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
const ICONS = "chrome://browser/content/custom/icons/";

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

/** Every q the stand-in site was asked for since the last call. */
async function asked() {
  let response = await fetch(`${ENDPOINT}?log`, { cache: "no-store" });
  return response.json();
}

function search(text) {
  let controller = new AbortController();
  return {
    found: QuickSearch.search(text, controller.signal),
    abort: () => controller.abort(),
  };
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
  await asked();
  registerCleanupFunction(() => PlacesUtils.history.clear());
});

add_task(async function test_site_ranks() {
  let { places, limit } = await search("note").found;
  Assert.deepEqual(
    places.map(place => place.name),
    ["note", "philosophers notes"],
    "The site's order, not the list's"
  );
  Assert.equal(limit, 5);
  Assert.deepEqual(await asked(), ["note"], "Asked with what's typed");
});

add_task(async function test_wrong_password_is_no_places() {
  await SpecialPowers.pushPrefEnv({
    set: [["browser.custom.quickSearch.password", "wrong"]],
  });
  let { places } = await search("gym").found;
  Assert.deepEqual(places, [], "A 401 lists no places");
  await SpecialPowers.popPrefEnv();
  await asked();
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
  let { places } = await search("gym").found;
  Assert.equal(places.length, 2, "Read the password from a file");
  await SpecialPowers.popPrefEnv();
  await IOUtils.remove(file);
  await asked();
});

add_task(async function test_waits_for_typing_to_pause() {
  let { found, abort } = search("g");
  abort();
  await Assert.rejects(found, /AbortError/, "Dropped");
  // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
  await new Promise(resolve => setTimeout(resolve, DEBOUNCE_MS * 3));
  Assert.deepEqual(await asked(), [], "Never sent");
});

add_task(async function test_stale_answer_is_dropped() {
  let { found, abort } = search("slow");
  await TestUtils.waitForCondition(
    async () => (await asked()).includes("slow"),
    "Sent"
  );
  abort();
  await Assert.rejects(found, /AbortError/, "Dropped while it's answered");
});

add_task(function test_ask_url() {
  Assert.equal(
    askURL(" what's up? "),
    "https://example.com/home?ask=what%27s+up%3F"
  );
});

add_task(async function test_rows_in_the_sites_order() {
  let rows = await type("note");
  Assert.deepEqual(
    rows.map(row => row.url),
    [`${PAGE}?note`, `${PAGE}?pn`],
    '"note" before "philosophers notes"'
  );
  await closeView();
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
  Assert.deepEqual(
    rows.map(row => row.result.payload.icon),
    [`${ICONS}home.svg`, `${ICONS}home.svg`, `${ICONS}history.svg`],
    "The site's drawings"
  );
  Assert.ok(rows[0].heuristic, "Enter opens the first row");
  await closeView();
});

add_task(async function test_newer_typing_wins() {
  gURLBar.focus();
  gURLBar.search("slow");
  let rows = await type("gym");
  Assert.equal(rows[0].url, `${PAGE}?gym`, "What's typed now");
  // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
  await new Promise(resolve => setTimeout(resolve, 1500));
  Assert.equal(
    UrlbarTestUtils.getResultCount(window),
    rows.length,
    "The slow answer never lands"
  );
  Assert.equal(
    (await UrlbarTestUtils.getDetailsOfResultAt(window, 0)).url,
    `${PAGE}?gym`
  );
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
  Assert.equal(rows[0].result.payload.icon, `${ICONS}link.svg`);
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
