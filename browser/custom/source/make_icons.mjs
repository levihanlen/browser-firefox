/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Draws the browser's icons from life-nextjs's own, so the two stay the same:
//
//   node browser/custom/source/make_icons.mjs ~/life-nextjs
//
// Each file in content/icons named below is rewritten from the drawing of the
// same name in life-nextjs's scripts/lh-reader/icons.mjs.

import { writeFileSync } from "node:fs";
import process from "node:process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ICONS_FROM_SITE = {
  "adjustments-horizontal": "AdjustmentsHorizontal",
  "app-window": "AppWindow",
  "arrow-left": "ArrowLeft",
  "arrow-right": "ArrowRight",
  autoplay: "Autoplay",
  "autoplay-off": "AutoplayOff",
  bell: "Bell",
  "bell-off": "BellOff",
  bolt: "Bolt",
  bookmark: "Bookmark",
  books: "Book",
  camera: "Camera",
  "camera-off": "CameraOff",
  cardboards: "Cardboards",
  "cardboards-off": "CardboardsOff",
  check: "Check",
  "chevron-down": "ChevronDown",
  "chevron-left": "ChevronLeft",
  "chevron-right": "ChevronRight",
  "chevron-up": "ChevronUp",
  "chevrons-right": "ChevronsRight",
  dots: "Dots",
  download: "Download",
  file: "File",
  history: "History",
  home: "Home",
  "info-circle": "InfoCircle",
  language: "Language",
  link: "Link",
  lock: "Lock",
  "lock-exclamation": "LockExclamation",
  "lock-open": "LockOpen",
  "map-pin": "MapPin",
  "map-pin-off": "MapPinOff",
  menu: "Menu",
  microphone: "Microphone",
  "microphone-off": "MicrophoneOff",
  "picture-in-picture": "PictureInPicture",
  plus: "Plus",
  puzzle: "Puzzle",
  refresh: "Refresh",
  "screen-share": "ScreenShare",
  "screen-share-off": "ScreenShareOff",
  search: "Search",
  "search-plus": "SearchPlus",
  server: "Server",
  settings: "Settings",
  shield: "Shield",
  "shield-check": "ShieldCheck",
  "shield-exclamation": "ShieldExclamation",
  "shield-filled": "ShieldFilled",
  "shield-off": "ShieldOff",
  "shield-x": "ShieldX",
  sidebar: "LayoutSidebar",
  star: "Star",
  "star-filled": "StarFilled",
  tab: "Tab",
  user: "User",
  volume: "Volume",
  "volume-off": "VolumeOff",
  x: "X",
};

const site = process.argv[2];
if (!site) {
  console.error("usage: node make_icons.mjs <path to life-nextjs>");
  process.exit(1);
}

// eslint-disable-next-line no-unsanitized/method
const { ICONS, ICON_VIEW_BOX, iconPath } = await import(
  pathToFileURL(resolve(site, "scripts/lh-reader/icons.mjs")).href
);
const out = new URL("../content/icons/", import.meta.url);

for (const [file, drawing] of Object.entries(ICONS_FROM_SITE)) {
  if (!ICONS[drawing]) {
    throw new Error(`life-nextjs has no icon called ${drawing}`);
  }
  const svg =
    `<!-- life-nextjs's ${drawing}, from scripts/lh-reader/icons.mjs by browser/custom/source/make_icons.mjs. -->\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="${ICON_VIEW_BOX}" fill="context-fill"><path d="${iconPath(ICONS[drawing])}"/></svg>\n`;
  writeFileSync(new URL(`${file}.svg`, out), svg);
}

// The badges the address bar puts on a bookmark's or an open tab's row, over
// the corner of its icon. Firefox's sprites have four views: the badge, and
// the mask that cuts a notch for it out of the icon, each twice for
// right-to-left.
const [x, y, size] = ICON_VIEW_BOX.split(" ").map(Number);
const place = `translate(12 12) scale(${12 / size}) translate(${-x} ${-y})`;
for (const [file, drawing, what] of [
  ["badge-bookmark", "Bookmark", "bookmark"],
  ["badge-tab", "Tab", "open tab"],
]) {
  writeFileSync(
    new URL(`${file}.svg`, out),
    `<!-- life-nextjs's ${drawing} as the address bar's ${what} badge, by browser/custom/source/make_icons.mjs. -->
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
<view id="ltr-icon" viewBox="0 0 24 24"/>
<view id="ltr-mask" viewBox="24 0 24 24"/>
<view id="rtl-icon" viewBox="48 0 24 24"/>
<view id="rtl-mask" viewBox="72 0 24 24"/>
<path id="icon" transform="${place}" fill="context-fill" d="${iconPath(ICONS[drawing])}"/>
<g id="mask" transform="translate(24 0)"><rect fill="#fff" width="24" height="24"/><rect fill="#000" x="11" y="11" width="13" height="13"/></g>
<use href="#icon" transform="translate(72 0) scale(-1 1)"/>
<use href="#mask" transform="translate(120 0) scale(-1 1)"/>
</svg>
`
  );
}
