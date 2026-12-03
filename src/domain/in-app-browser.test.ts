import { describe, expect, test } from "vitest";
import { chromeIntentUrl, inAppBrowser, lineExternalUrl, plainUrl } from "./in-app-browser";

const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko)";
const CHROME = "Chrome/130.0 Mobile Safari/537.36";

describe("inAppBrowser", () => {
  test.each([
    ["LINE on iPhone", `${IOS} Mobile/15E148 Safari Line/14.19.0`, { os: "ios", line: true }],
    ["LINE on Android", `${ANDROID.replace("SM-S918B", "SM-S918B; wv")} Version/4.0 ${CHROME} Line/14.19.0/IAB`, { os: "android", line: true }],
    ["Facebook on iPhone", `${IOS} Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]`, { os: "ios", line: false }],
    ["Instagram on Android", `${ANDROID} ${CHROME} Instagram 350.0`, { os: "android", line: false }],
    ["TikTok on iPhone", `${IOS} Mobile/15E148 musical_ly_37.0 BytedanceWebview/d8a21`, { os: "ios", line: false }],
    ["an unnamed Android web view", `${ANDROID.replace("SM-S918B", "SM-S918B; wv")} Version/4.0 ${CHROME}`, { os: "android", line: false }],
  ])("spots %s", (_, ua, found) => expect(inAppBrowser(ua)).toEqual(found));

  test.each([
    ["Safari", `${IOS} Version/18.0 Mobile/15E148 Safari/604.1`],
    ["Chrome on iPhone", `${IOS} CriOS/130.0 Mobile/15E148 Safari/604.1`],
    ["an iPhone home-screen install", `${IOS} Mobile/15E148`],
    ["Chrome on Android", `${ANDROID} ${CHROME}`],
    ["Samsung Internet", `${ANDROID} SamsungBrowser/26.0 ${CHROME}`],
    ["a computer", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36"],
    ["the server", ""],
  ])("leaves %s alone", (_, ua) => expect(inAppBrowser(ua)).toBeNull());
});

describe("ways out", () => {
  const page = "https://chokprathan.com/register?ref=AB12#top";
  test("asks LINE once, keeping the other parameters", () => {
    const out = lineExternalUrl(page)!;
    expect(out).toBe("https://chokprathan.com/register?ref=AB12&openExternalBrowser=1#top");
    expect(lineExternalUrl(out)).toBeNull();
    expect(plainUrl(out)).toBe(page);
  });
  test("builds a Chrome address with the path and query", () => {
    expect(chromeIntentUrl(page)).toBe("intent://chokprathan.com/register?ref=AB12#Intent;scheme=https;package=com.android.chrome;end");
  });
});
