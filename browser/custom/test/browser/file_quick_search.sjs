/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Stands in for levihanlen.com/api/search/quick?q=. It ranks the way the site
// does at its simplest, the name itself, then names starting with the text,
// then names holding it, so its order differs from the list's. ?log answers
// with every q asked for, and clears them.

const PAGE =
  "https://example.com/browser/browser/custom/test/browser/file_search_page.html";

// Kept alive until it fires.
let gTimer;

const PLACES = [
  { name: "philosophers notes", url: "/pn", kind: "page", href: `${PAGE}?pn` },
  {
    name: "Gymnastics",
    url: "example.com/gymnastics",
    kind: "site",
    href: `${PAGE}?gymnastics`,
  },
  { name: "gym", url: "/gym", kind: "page", href: `${PAGE}?gym` },
  { name: "note", url: "/note", kind: "page", href: `${PAGE}?note` },
];

function rank(name, text) {
  name = name.toLowerCase();
  if (name == text) {
    return 0;
  }
  if (name.startsWith(text)) {
    return 1;
  }
  return name.includes(text) ? 2 : -1;
}

function handleRequest(request, response) {
  let params = new URLSearchParams(request.queryString);
  if (params.has("log")) {
    response.write(getState("quick-log") || "[]");
    setState("quick-log", "[]");
    return;
  }
  let q = params.get("q") ?? "";
  let log = JSON.parse(getState("quick-log") || "[]");
  log.push(q);
  setState("quick-log", JSON.stringify(log));

  if (
    !request.hasHeader("x-read2-password") ||
    request.getHeader("x-read2-password") != "test-password"
  ) {
    response.setStatusLine(request.httpVersion, 401, "Unauthorized");
    return;
  }
  let text = q.trim().toLowerCase();
  let results = PLACES.map(place => [rank(place.name, text), place])
    .filter(([step]) => step >= 0)
    .sort((a, b) => a[0] - b[0])
    .map(([, place]) => place)
    .slice(0, 5);
  let body = JSON.stringify({
    query: q,
    limit: 5,
    results,
    fallback: null,
    unsafe: false,
    ask: `https://example.com/home?ask=${encodeURIComponent(q)}`,
  });
  response.setHeader("Content-Type", "application/json");
  if (!text.startsWith("slow")) {
    response.write(body);
    return;
  }
  response.processAsync();
  gTimer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
  gTimer.initWithCallback(
    () => {
      response.write(body);
      response.finish();
    },
    1000,
    Ci.nsITimer.TYPE_ONE_SHOT
  );
}
