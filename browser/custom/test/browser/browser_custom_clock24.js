/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const PAGE =
  "data:text/html,<input id=time type=time><input id=local type=datetime-local><input id=date type=date>";

const HOUR_MINUTE = ["datetime-hour", "datetime-minute"];
const DATE = ["datetime-month", "datetime-day", "datetime-year"];

/**
 * @param {MozBrowser} browser
 * @param {string} id
 * @returns {Promise<string[]>}
 *   The fields the input with `id` shows, in order.
 */
function fieldsOf(browser, id) {
  return SpecialPowers.spawn(browser, [id], async inputId => {
    let input = content.document.getElementById(inputId);
    let shadowRoot = SpecialPowers.wrap(input).openOrClosedShadowRoot;
    await ContentTaskUtils.waitForCondition(
      () => shadowRoot?.querySelector(".datetime-edit-field"),
      "Waiting for the input's fields"
    );
    return [...shadowRoot.querySelectorAll(".datetime-edit-field")].map(field =>
      field.getAttribute("data-l10n-id")
    );
  });
}

/**
 * Opens the time input's picker and returns its document.
 *
 * @param {MozBrowser} browser
 * @returns {Promise<{panel: Element, document: Document}>}
 */
async function openPicker(browser) {
  let shown = BrowserTestUtils.waitForDateTimePickerPanelShown(window);
  await SpecialPowers.spawn(browser, [], () => {
    let input = content.document.getElementById("time");
    SpecialPowers.wrap(input)
      .openOrClosedShadowRoot.getElementById("picker-button")
      .click();
  });
  let panel = await shown;
  let frame = panel.querySelector("#DateTimePickerPanelPopupFrame");
  // The panel keeps its frame for the window's lifetime, which the shutdown
  // leak check would put down to this test.
  registerCleanupFunction(() => frame.remove());
  return { panel, document: frame.contentDocument };
}

async function closePicker(panel) {
  let hidden = BrowserTestUtils.waitForPopupEvent(panel, "hidden");
  panel.hidePopup();
  await hidden;
}

add_task(function test_default_pref() {
  Assert.ok(
    Services.prefs
      .getDefaultBranch("")
      .getBoolPref("browser.custom.clock24.enabled")
  );
});

add_task(async function test_times_are_24_hour() {
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    Assert.deepEqual(
      await fieldsOf(browser, "time"),
      HOUR_MINUTE,
      "A time is an hour and a minute, with no AM/PM"
    );
    Assert.deepEqual(
      await fieldsOf(browser, "local"),
      [...DATE, ...HOUR_MINUTE],
      "A date and time keeps the date's order and has no AM/PM"
    );
    Assert.deepEqual(
      await fieldsOf(browser, "date"),
      DATE,
      "A date keeps its order"
    );

    await SpecialPowers.spawn(browser, [], () =>
      content.document.getElementById("time").focus()
    );
    EventUtils.sendString("1845");
    let value = await SpecialPowers.spawn(
      browser,
      [],
      () => content.document.getElementById("time").value
    );
    Assert.equal(value, "18:45", "Typing 18:45 gives 18:45");

    let picker = await openPicker(browser);
    Assert.ok(
      !picker.document.querySelector("#spinner-time"),
      "The picker has no AM/PM"
    );
    let hours = [
      ...picker.document.querySelector("#spinner-hour").children,
    ].map(item => item.textContent);
    Assert.ok(hours.includes("18"), "The picker's hours go past 12");
    await closePicker(picker.panel);
  });
});

add_task(async function test_pref_off_is_12_hour() {
  await SpecialPowers.pushPrefEnv({
    set: [["browser.custom.clock24.enabled", false]],
  });
  await BrowserTestUtils.withNewTab(PAGE, async browser => {
    Assert.deepEqual(
      await fieldsOf(browser, "time"),
      [...HOUR_MINUTE, "datetime-dayperiod"],
      "A time has AM/PM again"
    );
    let picker = await openPicker(browser);
    Assert.ok(
      picker.document.querySelector("#spinner-time"),
      "So does the picker"
    );
    await closePicker(picker.panel);
  });
  await SpecialPowers.popPrefEnv();
});
