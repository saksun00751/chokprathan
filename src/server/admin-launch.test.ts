import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createLauncher } from "./admin-launch";

const config = { url: "https://admin.test/api/v1/game-launch", key: "L".repeat(32) };
const input = { userId: 7, productId: "PGSOFT", gameCode: "g", mobile: false, language: "th" };
const answer = (status: number, body: unknown) => async () => Response.json(body, { status });

describe("createLauncher", () => {
  const fetch = vi.fn();
  const logs = () => JSON.stringify(vi.mocked(console.warn).mock.calls);
  const launcher = (c: typeof config | null = config) => createLauncher({ config: () => c, fetch: fetch as unknown as typeof globalThis.fetch, timeoutMs: 20 });
  beforeEach(() => {
    fetch.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  test("is off when not configured", async () => {
    expect(await launcher(null)(input)).toEqual({ ok: false, error: "off" });
    expect(fetch).not.toHaveBeenCalled();
  });

  test("posts the request once with the key and follows no redirect", async () => {
    fetch.mockImplementation(answer(200, { url: "https://game.test/x" }));
    expect(await launcher()(input)).toEqual({ ok: true, url: "https://game.test/x" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: "POST", redirect: "error", cache: "no-store", headers: { Authorization: `Bearer ${config.key}` } });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(input);
  });

  test.each([
    ["notFound", answer(409, { error: "notFound" }), "notFound"],
    ["blocked", answer(409, { error: "blocked" }), "blocked"],
    ["too fast", answer(429, { error: "tooFast" }), "failed"],
    ["AMB failing", answer(502, { error: "failed" }), "failed"],
    ["a wrong key", answer(401, { error: "denied" }), "failed"],
    ["a URL that is not https", answer(200, { url: "http://game.test" }), "failed"],
    ["no answer", async () => Promise.reject(new TypeError("fetch failed")), "failed"],
    ["silence", (_: string, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener("abort", () => no(init.signal!.reason))), "failed"],
  ])("answers %s without retrying or logging the key", async (_, impl, error) => {
    fetch.mockImplementation(impl);
    expect(await launcher()(input)).toEqual({ ok: false, error });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(logs()).not.toContain(config.key);
  });
});
