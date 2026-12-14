/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

/* eslint-disable sdl/no-insecure-url */

const { CustomTheme } = ChromeUtils.importESModule(
  "moz-src:///browser/custom/CustomTheme.sys.mjs"
);

const sheetService = Cc[
  "@mozilla.org/content/style-sheet-service;1"
].getService(Ci.nsIStyleSheetService);

const SITE_BACKGROUND = "rgb(18, 18, 18)";
const SITE_LIGHT = "rgb(58, 58, 58)";
const SITE_FONT = "Custom EB Garamond";
const ROW = 32;

// The custom pages' stylesheets, read as text and held to life-nextjs's
// rules, as its designSystem.test.ts holds the site's pages.
const SHEETS = [
  "theme.css",
  "site-timer.css",
  "gatekeeper.css",
  "embed-blocked.css",
  "tab-number-hints.css",
];

const RULES = [
  {
    rule: "colors are solid: nothing see-through",
    pattern:
      /\b(?:rgba|hsla)\(|\b(?:rgb|hsl|oklch)\([^)]*\/|#[0-9a-f]{8}\b|\bopacity:(?!\s*1\b)/i,
  },
  {
    rule: "corners are square",
    pattern: /border-radius[\w-]*:\s*(?!\s|0\b|0px\b|0 !|var\()/,
  },
  {
    rule: "no shadows",
    pattern: /box-shadow[\w-]*:\s*(?!\s|none\b|transparent\b|var\()/,
  },
  {
    rule: "the smallest size is 14px",
    pattern:
      /font-size[\w-]*:\s*(?:[0-9]|1[0-3])(?:\.\d+)?px|font-size[\w-]*:\s*0?\.\d+(?:rem|em)/,
  },
  {
    rule: "two weights: normal and 500",
    pattern: /font-weight[\w-]*:\s*(?!\s|normal\b|500\b|var\(|400 800)/,
  },
  { rule: "one font: nothing is monospace", pattern: /\bmonospace\b/ },
  {
    rule: "nothing animates",
    pattern: /\btransition:\s*(?!\s|none\b)|\banimation:\s*(?!\s|none\b)/,
  },
  { rule: "lines are solid", pattern: /\b(?:dashed|dotted)\b/ },
];

function isRegistered() {
  return sheetService.sheetRegistered(
    CustomTheme.SHEET_URI,
    sheetService.USER_SHEET
  );
}

function toolboxBackground() {
  return getComputedStyle(document.getElementById("nav-bar")).backgroundColor;
}

function box(element) {
  return element.getBoundingClientRect();
}

add_task(function test_browser_window_is_themed() {
  Assert.ok(isRegistered(), "The theme sheet is registered");
  Assert.equal(toolboxBackground(), SITE_BACKGROUND);

  let label = gBrowser.selectedTab.querySelector(".tab-label");
  Assert.ok(getComputedStyle(label).fontFamily.includes(SITE_FONT));
  Assert.equal(getComputedStyle(label).fontSize, "14px", "Text is text-sm");

  let tabStyle = getComputedStyle(
    gBrowser.selectedTab.querySelector(".tab-background")
  );
  Assert.equal(tabStyle.borderTopLeftRadius, "0px", "Corners are square");
  Assert.equal(
    tabStyle.backgroundColor,
    SITE_LIGHT,
    "The selected tab takes the light shade"
  );
});

add_task(function test_every_line_is_a_row() {
  for (let id of ["TabsToolbar", "nav-bar"]) {
    Assert.equal(
      box(document.getElementById(id)).height,
      ROW,
      `${id} is one row`
    );
  }
  Assert.equal(box(gBrowser.selectedTab).height, ROW, "A tab is one row");
  Assert.equal(box(gURLBar.querySelector(".urlbar-background")).height, ROW);

  let back = document.getElementById("back-button");
  let forward = document.getElementById("forward-button");
  for (let button of [back, forward]) {
    Assert.equal(box(button).width, ROW, `${button.id} is a square`);
    Assert.equal(box(button).height, ROW, `${button.id} is a square`);
  }
  if (back.nextElementSibling == forward) {
    Assert.equal(box(back).right, box(forward).left, "Squares touch");
  }

  let close = gBrowser.selectedTab.querySelector(".tab-close-button");
  Assert.equal(box(close).width, ROW, "Close is a square");
  Assert.equal(box(close).right, box(gBrowser.selectedTab).right);
});

add_task(async function test_icons_are_the_sites() {
  Assert.equal(
    getComputedStyle(document.getElementById("back-button")).listStyleImage,
    'url("chrome://browser/content/custom/icons/arrow-left.svg")'
  );
  let response = await fetch(
    "chrome://browser/content/custom/icons/arrow-left.svg"
  );
  Assert.ok(
    (await response.text()).includes("life-nextjs's ArrowLeft"),
    "The icon is drawn from life-nextjs's"
  );
});

add_task(async function test_firefox_drawings_are_the_sites() {
  for (let [url, drawing] of [
    ["chrome://global/skin/icons/search-glass.svg", "Search"],
    ["chrome://global/skin/icons/defaultFavicon.svg", "File"],
    ["chrome://browser/skin/history.svg", "History"],
    ["chrome://browser/skin/bookmark.svg", "Bookmark"],
    ["chrome://browser/skin/forward.svg", "ArrowRight"],
    ["chrome://browser/skin/urlbar/badge-bookmark.svg", "Bookmark"],
    ["chrome://browser/skin/urlbar/badge-tab.svg", "Tab"],
    ["chrome://browser/skin/trust-icon-active.svg", "ShieldCheck"],
    ["chrome://browser/skin/permissions.svg", "AdjustmentsHorizontal"],
    ["chrome://browser/skin/reader-mode.svg", "Book"],
    ["chrome://browser/skin/notification-icons/geo.svg", "MapPin"],
    ["chrome://global/skin/icons/security-warning.svg", "LockExclamation"],
  ]) {
    let response = await fetch(url);
    Assert.ok(
      (await response.text()).includes(`life-nextjs's ${drawing}`),
      `${url} is the site's ${drawing}`
    );
  }
  Assert.equal(
    getComputedStyle(
      document.querySelector("#picture-in-picture-button > .urlbar-icon")
    ).listStyleImage,
    'url("chrome://browser/content/custom/icons/picture-in-picture.svg")',
    "The address bar's picture-in-picture button"
  );
});

add_task(function test_account_button_is_plain() {
  // It isn't in the top bar unless put back with Customize Toolbar.
  CustomizableUI.addWidgetToArea(
    "fxa-toolbar-menu-button",
    CustomizableUI.AREA_NAVBAR
  );
  registerCleanupFunction(() =>
    CustomizableUI.removeWidgetFromArea("fxa-toolbar-menu-button")
  );
  let button = document.getElementById("fxa-toolbar-menu-button");
  let image = document.getElementById("fxa-avatar-image");
  let style = getComputedStyle(image);
  Assert.equal(
    style.listStyleImage,
    'url("chrome://browser/content/custom/icons/user.svg")',
    "The site's User, not an avatar"
  );
  Assert.equal(style.borderTopLeftRadius, "0px", "Not cut into a circle");
  Assert.equal(style.width, "18px", "The size of every icon");
  let stack = button.querySelector(".toolbarbutton-badge-stack");
  button.classList.add("avatar-button-background");
  Assert.equal(getComputedStyle(stack).borderTopWidth, "0px", "No ring");
  button.classList.remove("avatar-button-background");
  Assert.equal(
    getComputedStyle(button.querySelector(".avatar-container"), "::after")
      .display,
    "none",
    "No dot"
  );
});

add_task(async function test_inactive_window_looks_active() {
  // As on Levi's desktop, where Firefox draws its own title bar, the part
  // that fades.
  let root = document.documentElement;
  let drawsTitlebar = root.hasAttribute("customtitlebar");
  root.setAttribute("customtitlebar", "");
  registerCleanupFunction(() =>
    root.toggleAttribute("customtitlebar", drawsTitlebar)
  );
  let titlebars = [...document.querySelectorAll(".browser-titlebar")];
  let before = titlebars.map(bar => getComputedStyle(bar).color);
  let other = await BrowserTestUtils.openNewBrowserWindow();
  await TestUtils.waitForCondition(
    () => document.documentElement.matches(":-moz-window-inactive"),
    "This window is behind the new one"
  );
  Assert.greater(titlebars.length, 0);
  titlebars.forEach((bar, index) => {
    let style = getComputedStyle(bar);
    Assert.equal(style.opacity, "1", `${bar.id} doesn't fade`);
    Assert.equal(style.color, before[index], `${bar.id} keeps its color`);
  });
  Assert.equal(toolboxBackground(), SITE_BACKGROUND);
  Assert.equal(
    getComputedStyle(document.body).backgroundColor,
    SITE_BACKGROUND,
    "Neither does the window"
  );
  await BrowserTestUtils.closeWindow(other);
});

add_task(async function test_menu_rows() {
  let menu = document.getElementById("tabContextMenu");
  let shown = BrowserTestUtils.waitForEvent(menu, "popupshown");
  menu.openPopup(gBrowser.selectedTab, "after_start");
  await shown;

  let items = menu.querySelectorAll(":scope > menuitem:not([hidden])");
  for (let item of items) {
    Assert.equal(box(item).height, ROW, `${item.id} is one row`);
    Assert.equal(getComputedStyle(item).textTransform, "lowercase");
  }

  let content = box(menu.shadowRoot.querySelector("[part~=content]"));
  let border = parseFloat(
    getComputedStyle(menu.shadowRoot.querySelector("[part~=content]"))
      .borderTopWidth
  );
  let first = box(items[0]);
  Assert.less(
    Math.abs(first.top - content.top - border),
    1,
    "The first row reaches the menu's line"
  );
  Assert.less(
    Math.abs(first.left - content.left - border),
    1,
    "Rows reach the menu's sides"
  );
  Assert.less(
    Math.abs(content.right - first.right - border),
    1,
    "Rows reach the menu's sides"
  );

  let hidden = BrowserTestUtils.waitForEvent(menu, "popuphidden");
  menu.hidePopup();
  await hidden;
});

add_task(async function test_lists_of_choices_have_no_padding() {
  let shown = BrowserTestUtils.waitForEvent(PanelUI.panel, "popupshown");
  PanelUI.show();
  await shown;
  let body = PanelUI.panel.querySelector(
    "#appMenu-mainView .panel-subview-body"
  );
  Assert.equal(getComputedStyle(body).paddingTop, "0px", "App menu");
  Assert.equal(getComputedStyle(body).paddingLeft, "0px", "App menu");
  let hidden = BrowserTestUtils.waitForEvent(PanelUI.panel, "popuphidden");
  PanelUI.hide();
  await hidden;

  let results = gURLBar.querySelector(".urlbarView-results");
  Assert.equal(getComputedStyle(results).paddingTop, "0px", "Suggestions");
  Assert.equal(getComputedStyle(results).paddingLeft, "0px", "Suggestions");
});

add_task(function test_page_names_keep_their_case() {
  Assert.equal(
    getComputedStyle(gBrowser.selectedTab.querySelector(".tab-label"))
      .textTransform,
    "none",
    "A tab's title is written by the page"
  );
});

add_task(function test_nothing_animates() {
  Assert.equal(Services.prefs.getIntPref("ui.prefersReducedMotion"), 1);
  for (let element of document.querySelectorAll(
    "#navigator-toolbox .toolbarbutton-icon, .tabbrowser-tab"
  )) {
    Assert.ok(
      getComputedStyle(element)
        .transitionDuration.split(",")
        .every(duration => parseFloat(duration) == 0),
      "No fade"
    );
  }
});

add_task(async function test_sheets_follow_the_rules() {
  for (let name of SHEETS) {
    let response = await fetch(`chrome://browser/content/custom/${name}`);
    let lines = (await response.text())
      .replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, " "))
      .split("\n");
    let found = lines.flatMap((line, index) =>
      RULES.filter(({ pattern }) => pattern.test(line)).map(
        ({ rule }) => `${name}:${index + 1}  ${rule}  (${line.trim()})`
      )
    );
    Assert.deepEqual(found, [], `${name} follows the design system`);
  }
});

add_task(async function test_font_is_available() {
  let faces = await document.fonts.load(`16px "${SITE_FONT}"`);
  Assert.greater(faces.length, 0, "EB Garamond loads from chrome://");
});

add_task(async function test_web_pages_are_not_themed() {
  await BrowserTestUtils.withNewTab(
    "data:text/html,<p>plain web page</p>",
    async browser => {
      let fontFamily = await SpecialPowers.spawn(
        browser,
        [],
        () => content.getComputedStyle(content.document.body).fontFamily
      );
      Assert.ok(!fontFamily.includes(SITE_FONT), "Web content keeps its font");
    }
  );
});

add_task(async function test_pref_turns_theme_off() {
  await SpecialPowers.pushPrefEnv({
    set: [["browser.custom.theme.enabled", false]],
  });
  Assert.ok(!isRegistered(), "The sheet is unregistered");
  Assert.notEqual(toolboxBackground(), SITE_BACKGROUND);

  await SpecialPowers.popPrefEnv();
  Assert.ok(isRegistered(), "The sheet is registered again");
  Assert.equal(toolboxBackground(), SITE_BACKGROUND);
});

add_task(function test_scrollbars_match_the_site() {
  let prefs = Services.prefs.getDefaultBranch("");
  Assert.equal(prefs.getIntPref("widget.non-native-theme.scrollbar.style"), 2);
  Assert.equal(
    prefs.getIntPref("widget.non-native-theme.scrollbar.size.override"),
    8
  );
  Assert.equal(prefs.getCharPref("ui.themedScrollbarThumb"), "#3a3a3a");
  Assert.equal(prefs.getCharPref("ui.themedScrollbarThumbHover"), "#a0a0a0");
  Assert.equal(
    getComputedStyle(document.documentElement).scrollbarColor,
    "auto",
    "The browser window's scrollbars use the scrollbar prefs"
  );
});

add_task(async function test_own_sites_let_go_of_scrollbar_color() {
  const path = "browser/browser/custom/test/browser/file_site_keys.html";
  for (let [host, expected] of [
    ["127.0.0.1:8888", "auto"],
    ["mochi.test:8888", "rgb(58, 58, 58) rgba(0, 0, 0, 0)"],
  ]) {
    await BrowserTestUtils.withNewTab(
      `http://${host}/${path}`,
      async browser => {
        let color = await SpecialPowers.spawn(browser, [], () => {
          let style = content.document.createElement("style");
          style.textContent = "* { scrollbar-color: #3a3a3a transparent; }";
          content.document.documentElement.append(style);
          return content.getComputedStyle(content.document.documentElement)
            .scrollbarColor;
        });
        Assert.equal(color, expected, `scrollbar-color on ${host}`);
      }
    );
  }
});
