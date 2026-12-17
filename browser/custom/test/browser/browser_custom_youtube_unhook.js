/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { YouTubeUnhook, redirectFor, videoIdFor } = ChromeUtils.importESModule(
  "moz-src:///browser/custom/YouTubeUnhook.sys.mjs"
);

const PAGE_URL =
  "https://example.com/browser/browser/custom/test/browser/file_tab_windows.html";
const VIDEO = "dQw4w9WgXcQ";
const OTHER_VIDEO = "jNQXAC9IVRw";
const WAIT_MS = 2 * 60 * 1000;

function watchURI(id, extra = "") {
  return Services.io.newURI(`https://www.youtube.com/watch?v=${id}${extra}`);
}

let clock = 1_000_000;

/**
 * Moves the fake wall clock on and lets YouTubeUnhook see the new time, as
 * any tab or window change would.
 *
 * @param {number} ms
 */
function advance(ms) {
  clock += ms;
  YouTubeUnhook.updateAll();
}

function wait(browser, what = "comments") {
  return YouTubeUnhook.stateFor(browser)?.waits[what];
}

/**
 * A tab that YouTubeUnhook takes to be on `id`. Its page is a local one, since
 * tests can't reach YouTube.
 *
 * @param {string} id
 */
async function openVideoTab(id = VIDEO) {
  let tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE_URL);
  YouTubeUnhook.onLocationChange(tab.linkedBrowser, watchURI(id), false);
  return tab;
}

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [["browser.custom.gatekeeper.enabled", false]],
  });
  let { now } = YouTubeUnhook;
  YouTubeUnhook.now = () => clock;
  registerCleanupFunction(() => {
    YouTubeUnhook.now = now;
    YouTubeUnhook._pages.clear();
  });
});

add_task(function test_video_id_for() {
  Assert.equal(videoIdFor(watchURI(VIDEO)), VIDEO);
  Assert.equal(videoIdFor(watchURI(VIDEO, "&t=42s&list=PL1")), VIDEO);
  Assert.equal(videoIdFor(`https://youtube.com/watch?v=${VIDEO}`), VIDEO);
  Assert.equal(videoIdFor("https://www.youtube.com/"), null);
  Assert.equal(videoIdFor(`https://www.youtube.com/shorts/${VIDEO}`), null);
  Assert.equal(videoIdFor(`https://music.youtube.com/watch?v=${VIDEO}`), null);
  Assert.equal(videoIdFor(`https://example.com/watch?v=${VIDEO}`), null);
  Assert.equal(videoIdFor("https://www.youtube.com/watch?v=<b>"), null);
  Assert.equal(videoIdFor(null), null);
});

add_task(function test_redirect_for() {
  Assert.equal(
    redirectFor(`https://www.youtube.com/shorts/${VIDEO}`),
    `https://www.youtube.com/watch?v=${VIDEO}`,
    "A short opens as a normal video"
  );
  Assert.equal(
    redirectFor(`https://youtube.com/shorts/${VIDEO}?feature=share`),
    `https://www.youtube.com/watch?v=${VIDEO}`
  );
  Assert.equal(
    redirectFor(`https://m.youtube.com/shorts/${VIDEO}`),
    `https://www.youtube.com/watch?v=${VIDEO}`
  );
  Assert.equal(
    redirectFor(`https://m.youtube.com/watch?v=${VIDEO}&t=5`),
    `https://www.youtube.com/watch?v=${VIDEO}&t=5`,
    "The phone site opens as the desktop one"
  );
  Assert.equal(redirectFor("https://www.youtube.com/feed/subscriptions"), null);
  Assert.equal(
    redirectFor("https://www.youtube.com/shorts/"),
    "https://www.youtube.com/",
    "The Shorts feed opens as the home page"
  );
  Assert.equal(redirectFor(`https://example.com/shorts/${VIDEO}`), null);
  Assert.equal(redirectFor("not a url"), null);
});

add_task(async function test_hidden_until_pressed() {
  let tab = await openVideoTab();
  let browser = tab.linkedBrowser;
  for (let what of ["comments", "recommendations"]) {
    Assert.equal(wait(browser, what).state, "hidden", `${what} start hidden`);
  }
  advance(WAIT_MS * 10);
  Assert.equal(wait(browser).state, "hidden", "Time alone shows nothing");

  YouTubeUnhook.startWait(browser, "everything", VIDEO);
  YouTubeUnhook.startWait(browser, "comments", OTHER_VIDEO);
  Assert.equal(wait(browser).state, "hidden", "Only a line on this video");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_wait_counts_on_the_wall_clock() {
  let tab = await openVideoTab();
  let browser = tab.linkedBrowser;
  YouTubeUnhook.startWait(browser, "comments", VIDEO);
  let comments = wait(browser);
  Assert.equal(comments.state, "waiting");
  Assert.ok(comments.counting, "Counts while the tab is in view");
  Assert.equal(comments.remainingMs, WAIT_MS);

  // Nothing updates YouTubeUnhook in between: what's left comes from the
  // time on the clock, not from how often it was asked.
  clock += 45 * 1000;
  Assert.equal(wait(browser).remainingMs, WAIT_MS - 45 * 1000);

  YouTubeUnhook.startWait(browser, "comments", VIDEO);
  Assert.equal(
    wait(browser).remainingMs,
    WAIT_MS - 45 * 1000,
    "Pressing again doesn't restart it"
  );

  advance(WAIT_MS - 45 * 1000 - 1);
  Assert.equal(wait(browser).state, "waiting", "Not a moment early");
  advance(1);
  Assert.equal(wait(browser).state, "shown");
  Assert.equal(
    wait(browser, "recommendations").state,
    "hidden",
    "Showing the comments doesn't show the recommendations"
  );
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_pauses_on_another_tab() {
  let tab = await openVideoTab();
  let browser = tab.linkedBrowser;
  YouTubeUnhook.startWait(browser, "recommendations", VIDEO);
  advance(30 * 1000);

  let other = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE_URL);
  YouTubeUnhook.updateAll();
  let recommendations = wait(browser, "recommendations");
  Assert.ok(!recommendations.counting, "Paused on another tab");
  Assert.equal(recommendations.remainingMs, WAIT_MS - 30 * 1000);

  advance(WAIT_MS * 5);
  Assert.equal(wait(browser, "recommendations").state, "waiting");
  Assert.equal(
    wait(browser, "recommendations").remainingMs,
    WAIT_MS - 30 * 1000,
    "Time away doesn't count and doesn't reset it"
  );

  await BrowserTestUtils.switchTab(gBrowser, tab);
  YouTubeUnhook.updateAll();
  Assert.ok(wait(browser, "recommendations").counting, "Counts again");
  advance(WAIT_MS - 30 * 1000);
  Assert.equal(wait(browser, "recommendations").state, "shown");

  BrowserTestUtils.removeTab(other);
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_pauses_in_an_unfocused_window() {
  let tab = await openVideoTab();
  let browser = tab.linkedBrowser;
  YouTubeUnhook.startWait(browser, "comments", VIDEO);
  advance(10 * 1000);

  let win = await BrowserTestUtils.openNewBrowserWindow();
  await TestUtils.waitForCondition(
    () => Services.focus.activeWindow == win,
    "The new window has focus"
  );
  YouTubeUnhook.updateAll();
  Assert.ok(!wait(browser).counting, "Paused while another window has focus");
  advance(WAIT_MS);
  Assert.equal(wait(browser).remainingMs, WAIT_MS - 10 * 1000);

  await BrowserTestUtils.closeWindow(win);
  await SimpleTest.promiseFocus(window);
  YouTubeUnhook.updateAll();
  Assert.ok(wait(browser).counting, "Counts once its window has focus again");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_pauses_while_asleep() {
  let tab = await openVideoTab();
  let browser = tab.linkedBrowser;
  YouTubeUnhook.startWait(browser, "comments", VIDEO);
  advance(10 * 1000);
  YouTubeUnhook.observe(null, "sleep_notification");
  advance(WAIT_MS);
  YouTubeUnhook.observe(null, "wake_notification");
  Assert.equal(wait(browser).remainingMs, WAIT_MS - 10 * 1000);
  Assert.ok(wait(browser).counting);
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_two_videos_in_two_tabs() {
  let first = await openVideoTab(VIDEO);
  let second = await openVideoTab(OTHER_VIDEO);
  YouTubeUnhook.startWait(second.linkedBrowser, "comments", OTHER_VIDEO);
  advance(20 * 1000);
  await BrowserTestUtils.switchTab(gBrowser, first);
  YouTubeUnhook.updateAll();
  YouTubeUnhook.startWait(first.linkedBrowser, "comments", VIDEO);
  advance(20 * 1000);

  Assert.equal(wait(first.linkedBrowser).remainingMs, WAIT_MS - 20 * 1000);
  Assert.ok(wait(first.linkedBrowser).counting);
  Assert.equal(wait(second.linkedBrowser).remainingMs, WAIT_MS - 20 * 1000);
  Assert.ok(!wait(second.linkedBrowser).counting, "Only the tab in view");
  BrowserTestUtils.removeTab(first);
  BrowserTestUtils.removeTab(second);
});

add_task(async function test_leaving_the_video_cancels() {
  let tab = await openVideoTab();
  let browser = tab.linkedBrowser;
  YouTubeUnhook.startWait(browser, "comments", VIDEO);
  advance(WAIT_MS - 1000);

  YouTubeUnhook.onLocationChange(browser, watchURI(OTHER_VIDEO), true);
  Assert.equal(YouTubeUnhook.stateFor(browser).videoId, OTHER_VIDEO);
  Assert.equal(wait(browser).state, "hidden", "The next video starts hidden");

  YouTubeUnhook.onLocationChange(browser, watchURI(VIDEO), true);
  advance(WAIT_MS);
  Assert.equal(wait(browser).state, "hidden", "Coming back starts over");

  YouTubeUnhook.startWait(browser, "comments", VIDEO);
  YouTubeUnhook.onLocationChange(
    browser,
    Services.io.newURI("https://www.youtube.com/"),
    true
  );
  Assert.equal(YouTubeUnhook.stateFor(browser), null, "Not on a video");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_shown_for_this_video_only() {
  let tab = await openVideoTab();
  let browser = tab.linkedBrowser;
  YouTubeUnhook.startWait(browser, "comments", VIDEO);
  advance(WAIT_MS);
  Assert.equal(wait(browser).state, "shown");

  YouTubeUnhook.onLocationChange(browser, watchURI(VIDEO, "&t=90s"), true);
  Assert.equal(
    wait(browser).state,
    "shown",
    "Moving to a time in the same video keeps them"
  );

  YouTubeUnhook.onLocationChange(browser, watchURI(VIDEO), false);
  Assert.equal(wait(browser).state, "hidden", "A reload hides them again");

  YouTubeUnhook.startWait(browser, "comments", VIDEO);
  advance(WAIT_MS);
  YouTubeUnhook.onLocationChange(browser, watchURI(OTHER_VIDEO), true);
  Assert.equal(wait(browser).state, "hidden", "The next video hides them");
  BrowserTestUtils.removeTab(tab);
});

add_task(async function test_closing_the_tab_forgets_it() {
  let tab = await openVideoTab();
  let { browserId } = tab.linkedBrowser;
  YouTubeUnhook.startWait(tab.linkedBrowser, "comments", VIDEO);
  BrowserTestUtils.removeTab(tab);
  await TestUtils.waitForCondition(
    () => !BrowsingContext.getCurrentTopByBrowserId(browserId),
    "The tab is gone"
  );
  YouTubeUnhook.updateAll();
  Assert.ok(!YouTubeUnhook._pages.has(browserId));
});

add_task(async function test_real_navigation_follows_the_address() {
  let tab = await openVideoTab();
  let browser = tab.linkedBrowser;
  YouTubeUnhook.startWait(browser, "comments", VIDEO);
  BrowserTestUtils.startLoadingURIString(browser, PAGE_URL + "?other");
  await BrowserTestUtils.browserLoaded(browser);
  Assert.equal(
    YouTubeUnhook.stateFor(browser),
    null,
    "Going to another site cancels the wait"
  );
  BrowserTestUtils.removeTab(tab);
});
