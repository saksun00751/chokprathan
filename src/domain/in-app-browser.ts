/**
 * Phones often open our links inside another app's browser (LINE, Facebook, TikTok), where sign-in
 * does not stick and games may not open. These rules spot that and build the way out. Pure.
 */
export interface InAppBrowser {
  os: "android" | "ios";
  /** LINE opens an address in the phone's browser when asked to in the query. */
  line: boolean;
}

const LINE = /\bLine\//i;
// Named apps, then "; wv)", which marks any Android web view. iOS has no such general mark that
// leaves home-screen installs alone, so there only the named apps count.
const APPS = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|MessengerForiOS|musical_ly|BytedanceWebview|TikTok|trill_|MicroMessenger|Twitter/i;
const ANDROID_WEB_VIEW = /; wv\)/;

/** null on computers and in ordinary phone browsers. */
export function inAppBrowser(userAgent: string): InAppBrowser | null {
  const os = /Android/i.test(userAgent) ? "android" : /iPhone|iPad|iPod/.test(userAgent) ? "ios" : null;
  if (!os) return null;
  const line = LINE.test(userAgent);
  if (!line && !APPS.test(userAgent) && !(os === "android" && ANDROID_WEB_VIEW.test(userAgent))) return null;
  return { os, line };
}

const LINE_PARAM = "openExternalBrowser";

/** The same address asking LINE to leave; null when it already asked (so it is never retried in a loop). */
export function lineExternalUrl(href: string): string | null {
  const url = new URL(href);
  if (url.searchParams.has(LINE_PARAM)) return null;
  url.searchParams.set(LINE_PARAM, "1");
  return url.toString();
}

/** The address as it should be copied: without our own request to LINE. */
export function plainUrl(href: string): string {
  const url = new URL(href);
  url.searchParams.delete(LINE_PARAM);
  return url.toString();
}

/** An Android address that opens the page in Chrome. The part after "#" cannot travel in it. */
export function chromeIntentUrl(href: string): string {
  const url = new URL(href);
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${url.protocol.slice(0, -1)};package=com.android.chrome;end`;
}
