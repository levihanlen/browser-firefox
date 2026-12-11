/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* global locked, pref, sticky */

// The prebuilt engine in artifact builds was compiled for Firefox and looks
// for "Firefox GPU Helper" and "Firefox Media Plugin Helper", while this app
// packages "lh browser ..." helpers. Those helpers only exist to carry
// Mozilla's code-signing entitlements, so run both process types in
// plugin-container instead.
pref("layers.gpu-process-executable.enabled", false);
pref("media.plugin_helper_process.enabled", false);

// Theme matching levihanlen.com (CustomTheme.sys.mjs, content/theme.css).
// macOS context menus are drawn natively unless this is off, and native menus
// can't be styled.
pref("browser.custom.theme.enabled", true);
pref("widget.macos.native-context-menus", false);
// Nothing animates. Firefox's own interface drops its motion when the system
// asks for less, so this asks for less, which websites that honor
// prefers-reduced-motion see too.
pref("ui.prefersReducedMotion", 1);
pref("toolkit.cosmeticAnimations.enabled", false);
// Find-in-page highlights in the site's colors: the current match as its
// selection (dark behind lightest), the others in the light shade.
pref("ui.textSelectAttentionBackground", "#a0a0a0");
pref("ui.textSelectAttentionForeground", "#121212");
pref("ui.textHighlightBackground", "#3a3a3a");
pref("ui.textHighlightForeground", "#e8e8e8");
// Scrollbars as life-nextjs draws them with ::-webkit-scrollbar: a square 8px
// bar edge to edge, light grey on nothing, dark grey under the pointer and
// while dragged, never fading out. Every page and the browser's own interface
// get it. Firefox's Linux scrollbar drawing is the only one with a square
// thumb that fills its track, so every platform uses it. thin is 8px too,
// since life-nextjs asks for it in Firefox. A page's own scrollbar-color still
// wins, except on Levi's own sites (theme.css).
pref("widget.non-native-theme.scrollbar.style", 2);
pref("widget.non-native-theme.scrollbar.size.override", 8);
pref("widget.non-native-theme.gtk.scrollbar.thumb-size", "1.0");
pref("widget.non-native-theme.gtk.scrollbar.round-thumb", false);
pref("widget.non-native-theme.gtk.scrollbar.thumb-cross-size", 32);
pref("layout.css.scrollbar-width-thin.disabled", true);
pref("ui.useOverlayScrollbars", 0);
pref("widget.gtk.overlay-scrollbars.enabled", false);
pref("ui.themedScrollbar", "transparent");
pref("ui.themedScrollbarThumb", "#3a3a3a");
pref("ui.themedScrollbarThumbHover", "#a0a0a0");
pref("ui.themedScrollbarThumbActive", "#a0a0a0");
// Time boxes on every site, and their picker, on a 24-hour clock: 18:45, with
// no AM/PM. Dates keep the locale's order.
pref("browser.custom.clock24.enabled", true);

// Home and new tab
pref("browser.startup.homepage", "https://www.levihanlen.com/home");
pref("browser.custom.newTabURL", "https://www.levihanlen.com/home");

// Search engine added and made the default once per profile by CustomStartup.
pref("browser.custom.searchEngine.name", "levihanlen.com");
pref(
  "browser.custom.searchEngine.url",
  "https://www.levihanlen.com/search?q={searchTerms}"
);

// Every site but Levi's own is covered by a Gatekeeper question, however it
// was reached: typed, followed from a link, or redirected to
// (CustomGatekeeper.sys.mjs). Answering lets the site through for a number of
// minutes, starting at defaultMinutes, that only run while it's in view. A
// visit lasts while a tab is on the site and for graceMinutes after the last
// one leaves. noLimitSites are registrable domains that get the question but no
// minutes: what's worked in for hours. The timed sites below lock themselves
// instead. allowedHosts and their subdomains are never asked about: sign-in and
// checkout pages that other sites send you through and back from.
pref("browser.custom.gatekeeper.enabled", true);
pref("browser.custom.gatekeeper.graceMinutes", 10);
pref("browser.custom.gatekeeper.defaultMinutes", 30);
pref(
  "browser.custom.gatekeeper.noLimitSites",
  "github.com,vercel.com,neon.tech,claude.ai,google.com"
);
pref("browser.custom.gatekeeper.waitSeconds", 1);
// For addresses with a word such as "nsfw" in them.
pref("browser.custom.gatekeeper.flaggedWaitSeconds", 10);
pref(
  "browser.custom.gatekeeper.allowedHosts",
  "keep.google.com,accounts.google.com,appleid.apple.com,idmsa.apple.com,login.microsoftonline.com,login.live.com,auth0.com,okta.com,checkout.stripe.com,paypal.com"
);

// Sites that lock until waited out and a Gatekeeper question is answered, ask
// how many minutes they'll take, and lock again when the time is up
// (SiteTimer.sys.mjs). Registrable domains, so youtube.com covers
// www.youtube.com and music.youtube.com. youtube-nocookie.com is where many
// sites embed YouTube videos from.
pref("browser.custom.siteTimer.enabled", true);
pref("browser.custom.siteTimer.waitSeconds", 120);
pref(
  "browser.custom.siteTimer.sites",
  "youtube.com,youtube-nocookie.com,spotify.com,reddit.com,x.com,twitter.com,instagram.com,facebook.com,tiktok.com,netflix.com,twitch.tv"
);
// Timed sites embedded in other sites, such as a YouTube video in an article,
// are blocked, with a button that opens them in a new tab, where they lock
// (EmbedBlocker.sys.mjs).
pref("browser.custom.siteTimer.blockEmbeds", true);

// Address bar: no recommendations. Firefox Suggest resets its own defaults by
// region at startup, so CustomStartup also turns it off once per profile, and
// sticky keeps that user value even while it matches this default.
pref("browser.urlbar.quicksuggest.enabled", false, sticky);
pref("browser.search.suggest.enabled", false);
pref("browser.urlbar.suggest.searches", false);
pref("browser.urlbar.suggest.trending", false);
pref("browser.urlbar.trending.featureGate", false);
pref("browser.urlbar.suggest.recentsearches", false);
pref("browser.urlbar.suggest.topsites", false);
pref("browser.urlbar.suggest.history", false);
pref("browser.urlbar.autoFill", false);

// /home's search in the address bar (QuickSearch.sys.mjs): Levi's places to go
// whose name holds what's typed, then history, five rows, numbered for
// Ctrl/Cmd+1-9, and Ctrl/Cmd+Enter asks the /ai agent. The places come from
// url, fetched with the site's password every refreshMinutes, never per key.
// The password is password if it's set (about:config, never committed), or
// else what's in passwordFile.
pref("browser.custom.quickSearch.enabled", true);
pref(
  "browser.custom.quickSearch.url",
  "https://www.levihanlen.com/api/search/quick"
);
pref("browser.custom.quickSearch.password", "");
pref(
  "browser.custom.quickSearch.passwordFile",
  "~/.config/levi-shell/password"
);
pref("browser.custom.quickSearch.refreshMinutes", 10);

// Tabs
// Every page is its own window, and the desktop's bar lists the windows, so
// there's no tab strip (TabWindows.sys.mjs). Ctrl+T, Ctrl+click, middle-click
// and every "in new tab" open a window, and so do links that open one from a
// page (target="_blank", window.open) or from another app.
pref("browser.custom.tabWindows.enabled", true);
pref("browser.link.open_newwindow", 2);
pref("browser.link.open_newwindow.override.external", 2);
// Ctrl+W on a window's only tab closes the window.
pref("browser.tabs.closeWindowWithLastTab", true);
pref("browser.tabs.loadInBackground", false);
// The desktop groups and tiles windows, so Firefox's own tab groups, split
// view and vertical tabs are off. Locked, so a profile that turned vertical
// tabs on doesn't keep a list of tabs in the sidebar.
pref("browser.tabs.groups.enabled", false, locked);
pref("browser.tabs.splitView.enabled", false, locked);
pref("sidebar.verticalTabs", false, locked);
// With one tab a window, there are no tabs to number.
pref("browser.custom.tabNumberHints.enabled", false);

// Telemetry, studies and experiments
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.usage.uploadEnabled", false);
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("toolkit.telemetry.archive.enabled", false);
pref("app.normandy.enabled", false);
pref("app.shield.optoutstudies.enabled", false);
pref("nimbus.rollouts.enabled", false);

// Sponsored content and recommendations
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref(
  "browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features",
  false
);
pref("browser.discovery.enabled", false);

// Mozilla first-run and what's-new pages
pref("browser.aboutwelcome.enabled", false);
pref("startup.homepage_welcome_url", "");
pref("startup.homepage_override_url", "");
