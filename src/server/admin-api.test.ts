import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createProviderSource } from "./admin-api";

const config = { url: "https://admin.test/api/v1/game-providers", key: "k".repeat(32) };
const provider = (id: string) => ({ id, name: id, group: "slot", sort: 0, enabled: true, available: true, logo: null, icon: null });
const good = (id: string) => async () => Response.json({ providers: [provider(id)] });
const fail = async () => new Response("no", { status: 401 });

describe("createProviderSource", () => {
  let now = 0;
  const fetch = vi.fn();
  const source = (c: typeof config | null = config) =>
    createProviderSource({ config: () => c, fetch: fetch as unknown as typeof globalThis.fetch, now: () => now, timeoutMs: 20 });
  beforeEach(() => {
    now = 1_000_000;
    fetch.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  test("asks nothing when the API is not configured", async () => {
    expect(await source(null)()).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  test("sends the key, follows no redirect, and reuses a good answer for 30 seconds", async () => {
    fetch.mockImplementation(good("A"));
    const get = source();
    expect(await get()).toEqual([provider("A")]);
    expect(fetch.mock.calls[0][1]).toMatchObject({ headers: { Authorization: `Bearer ${config.key}` }, redirect: "error", cache: "no-store" });
    now += 29_999;
    await get();
    expect(fetch).toHaveBeenCalledTimes(1);
    now += 1;
    await get();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test("asks again at once when a fresh answer is wanted", async () => {
    fetch.mockImplementation(good("A"));
    const get = source();
    await get();
    await get({ fresh: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test("keeps the last good answer when a call fails, and waits 10 seconds before the next", async () => {
    fetch.mockImplementationOnce(good("A")).mockImplementationOnce(fail).mockImplementation(good("B"));
    const get = source();
    await get();
    now += 30_000;
    expect(await get()).toEqual([provider("A")]);
    now += 9_999;
    expect(await get({ fresh: true })).toEqual([provider("A")]);
    expect(fetch).toHaveBeenCalledTimes(2);
    now += 1;
    expect(await get()).toEqual([provider("B")]);
  });

  test.each([
    ["a refusal", fail],
    ["a broken answer", async () => Response.json({ providers: [] })],
    ["text that is not JSON", async () => new Response("<html>")],
    ["a network error", async () => Promise.reject(new TypeError("fetch failed"))],
    [
      "silence past the timeout",
      (_: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))),
    ],
  ])("answers null after %s when nothing good was ever received", async (_, answer) => {
    fetch.mockImplementation(answer);
    expect(await source()()).toBeNull();
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(config.key);
  });

  test("shares one call between simultaneous requests", async () => {
    fetch.mockImplementation(good("A"));
    const get = source();
    await Promise.all([get(), get(), get({ fresh: true })]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
