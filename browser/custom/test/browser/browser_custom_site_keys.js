/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

/* eslint-disable sdl/no-insecure-url */

const { SiteKeys } = ChromeUtils.importESModule(
  "moz-src:///browser/custom/SiteKeys.sys.mjs"
);

const TEST_PATH = "browser/browser/custom/test/browser/file_site_keys.html";
const OWN_URL = `http://127.0.0.1:8888/${TEST_PATH}`;
const OTHER_URL = `http://mochi.test:8888/${TEST_PATH}`;

// A reserved key, and one the tab strip takes without a <key>.
const KEYS = [
  { key: "t", modifiers: { accelKey: true }, event: "TabOpen" },
  { key: "KEY_Tab", modifiers: { ctrlKey: true }, event: "TabSelect" },
];

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [
      // It would cover the other site's page and take its focus.
      ["browser.custom.gatekeeper.enabled", false],
      // A new tab would open levihanlen.com, which tests can't reach.
      ["browser.custom.newTabURL", "about:blank"],
    ],
  });
  // Set by the tab strip the first time Ctrl+Tab is used.
  registerCleanupFunction(() =>
    Services.prefs.clearUserPref("browser.engagement.ctrlTab.has-used")
  );
});

function keysSeen(browser) {
  return SpecialPowers.spawn(
    browser,
    [],
    () => content.wrappedJSObject.keys.length
  );
}

// Presses a key in the page at `url` and returns whether the page saw it and
// whether the browser did what the key does.
async function press(url, { key, modifiers, event }) {
  let other = BrowserTestUtils.addTab(gBrowser, "about:blank");
  let result = await BrowserTestUtils.withNewTab(url, async browser => {
    let tabs = gBrowser.tabs.length;
    let acted = false;
    let onEvent = () => (acted = true);
    gBrowser.tabContainer.addEventListener(event, onEvent);

    browser.focus();
    EventUtils.synthesizeKey(key, modifiers);
    await TestUtils.waitForCondition(
      async () => acted || (await keysSeen(browser)),
      "Waiting for the page or the browser to get the key"
    );
    // The browser acts on the page's reply, which is on its way by now.
    await TestUtils.waitForTick();
    await keysSeen(browser);
    await TestUtils.waitForTick();

    gBrowser.tabContainer.removeEventListener(event, onEvent);
    let seen = await keysSeen(browser);
    while (gBrowser.tabs.length > tabs) {
      BrowserTestUtils.removeTab(gBrowser.tabs.at(-1));
    }
    return { seen: !!seen, acted };
  });
  BrowserTestUtils.removeTab(other);
  return result;
}

add_task(function test_own_sites() {
  let own = spec => SiteKeys.isOwnSite(Services.io.newURI(spec));
  for (let spec of [
    "https://www.levihanlen.com/write2",
    "https://levihanlen.com/",
    "http://localhost:3000/note",
    "http://localhost:3100/",
    "http://127.0.0.1:3000/",
  ]) {
    Assert.ok(own(spec), `${spec} is one of his`);
  }
  for (let spec of [
    "http://www.levihanlen.com/",
    "https://notes.levihanlen.com/",
    "https://www.levihanlen.com.example.com/",
    "https://localhost:3000/",
    "http://localhost.example.com/",
    "http://127.0.0.2:3000/",
    "http://[::1]:3000/",
    "https://example.com/",
    "about:blank",
  ]) {
    Assert.ok(!own(spec), `${spec} isn't`);
  }
  Assert.ok(!SiteKeys.isOwnSite(null));
});

add_task(async function test_page_shortcut_wins_on_own_site() {
  for (let key of KEYS) {
    Assert.deepEqual(
      await press(`${OWN_URL}#handle`, key),
      { seen: true, acted: false },
      `The page takes ${key.key} and the browser leaves it alone`
    );
  }
});

add_task(async function test_unhandled_key_still_the_browsers() {
  for (let key of KEYS) {
    Assert.deepEqual(
      await press(OWN_URL, key),
      { seen: true, acted: true },
      `The page sees ${key.key}, leaves it, and the browser acts on it`
    );
  }
});

add_task(async function test_other_sites_unchanged() {
  for (let key of KEYS) {
    Assert.deepEqual(
      await press(`${OTHER_URL}#handle`, key),
      { seen: false, acted: true },
      `The browser keeps ${key.key} from a page on another site`
    );
  }
});

function fieldText(browser, id) {
  return SpecialPowers.spawn(browser, [id], fieldId => {
    let field = content.document.getElementById(fieldId);
    return field.value ?? field.textContent;
  });
}

async function pressInField(browser, id, key) {
  let before = await fieldText(browser, id);
  EventUtils.synthesizeKey(key, { accelKey: true });
  await TestUtils.waitForCondition(
    async () => (await fieldText(browser, id)) != before,
    `Waiting for accel+${key} to change #${id}`
  );
  // A second edit would come with the page's reply, which is back by now.
  await SpecialPowers.spawn(browser, [], () => {});
  await TestUtils.waitForTick();
  return fieldText(browser, id);
}

add_task(async function test_edit_keys_run_once_on_own_site() {
  await BrowserTestUtils.withNewTab(OWN_URL, async browser => {
    // preventDefault() clears isReplyEventFromRemoteContent, so replies are
    // told apart before the browser's listeners run.
    let replies = new WeakSet();
    let keydownReplies = [];
    let onCapture = event => {
      if (event.isReplyEventFromRemoteContent) {
        replies.add(event);
      }
    };
    let onKeyDown = event => {
      if (replies.has(event)) {
        keydownReplies.push(event.defaultPrevented);
      }
    };
    window.addEventListener("keydown", onCapture, true);
    window.addEventListener("keydown", onKeyDown, { mozSystemGroup: true });

    for (let id of ["textarea", "editable"]) {
      await SpecialPowers.spawn(browser, [id], fieldId =>
        content.document.getElementById(fieldId).focus()
      );
      browser.focus();
      SpecialPowers.clipboardCopyString("x");

      is(await pressInField(browser, id, "v"), "x", `#${id} pasted once`);
      is(await pressInField(browser, id, "v"), "xx", `#${id} pasted again`);
      is(await pressInField(browser, id, "z"), "x", `#${id} undid once`);

      EventUtils.synthesizeKey("a", { accelKey: true });
      is(await pressInField(browser, id, "x"), "", `#${id} cut`);
      is(await pressInField(browser, id, "v"), "x", `#${id} pasted the cut`);
    }

    window.removeEventListener("keydown", onCapture, true);
    window.removeEventListener("keydown", onKeyDown, { mozSystemGroup: true });
    Assert.ok(keydownReplies.length, "The page sent its keydowns back");
    Assert.ok(
      keydownReplies.every(prevented => prevented),
      "No keydown reply goes on to the macOS menu bar"
    );
  });
});
