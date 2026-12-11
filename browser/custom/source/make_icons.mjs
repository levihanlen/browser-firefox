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
  "arrow-left": "ArrowLeft",
  "arrow-right": "ArrowRight",
  bookmark: "Bookmark",
  books: "Book",
  check: "Check",
  "chevron-down": "ChevronDown",
  "chevron-left": "ChevronLeft",
  "chevron-right": "ChevronRight",
  "chevron-up": "ChevronUp",
  "chevrons-right": "ChevronsRight",
  dots: "Dots",
  download: "Download",
  history: "History",
  home: "Home",
  lock: "Lock",
  menu: "Menu",
  plus: "Plus",
  puzzle: "Puzzle",
  refresh: "Refresh",
  search: "Search",
  settings: "Settings",
  sidebar: "LayoutSidebar",
  star: "Star",
  "star-filled": "StarFilled",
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
