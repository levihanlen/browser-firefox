/* Any copyright is dedicated to the Public Domain.
 * http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Stands in for levihanlen.com/api/search/quick without q: every place.

const PAGE =
  "https://example.com/browser/browser/custom/test/browser/file_search_page.html";

function handleRequest(request, response) {
  if (
    !request.hasHeader("x-read2-password") ||
    request.getHeader("x-read2-password") != "test-password"
  ) {
    response.setStatusLine(request.httpVersion, 401, "Unauthorized");
    return;
  }
  response.setHeader("Content-Type", "application/json");
  response.write(
    JSON.stringify({
      query: "",
      limit: 5,
      results: [
        { name: "gym", url: "/gym", kind: "page", href: `${PAGE}?gym` },
        {
          name: "Gymnastics",
          url: "example.com/gymnastics",
          kind: "site",
          href: `${PAGE}?gymnastics`,
        },
        { name: "notes", url: "/note", kind: "page", href: `${PAGE}?notes` },
      ],
      fallback: null,
      unsafe: false,
      ask: null,
    })
  );
}
