import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createIconSource, readLocalIcon } from "./game-icons";

const NAME = "icon-pgsoft-0a1b2c3d.webp";
const image = async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/webp" } });

describe("createIconSource", () => {
  const fetch = vi.fn();
  const source = (configured = true, local: (n: string) => Promise<Buffer | null> = async () => null) =>
    createIconSource({ local, config: (n) => (configured ? { url: `https://admin.test/api/v1/game-icons/${n}`, key: "k".repeat(32) } : null), fetch: fetch as unknown as typeof globalThis.fetch });
  beforeEach(() => {
    fetch.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  test("fetches with the key, follows no redirect, and keeps a good picture", async () => {
    fetch.mockImplementation(image);
    const get = source();
    expect([...(await get(NAME))!]).toEqual([1, 2, 3]);
    await get(NAME);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toMatchObject([`https://admin.test/api/v1/game-icons/${NAME}`, { redirect: "error", headers: { Authorization: `Bearer ${"k".repeat(32)}` } }]);
  });
  test("uses this project's copy without asking the back office", async () => {
    expect([...(await source(false, async () => Buffer.from([9]))(NAME))!]).toEqual([9]);
    expect(fetch).not.toHaveBeenCalled();
  });
  test("does not remember a failure", async () => {
    const get = source();
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
    fetch.mockRejectedValueOnce(new Error("down"));
    fetch.mockResolvedValueOnce(new Response("<html>", { headers: { "content-type": "text/html" } }));
    expect([await get(NAME), await get(NAME), await get(NAME)]).toEqual([null, null, null]);
    fetch.mockImplementation(image);
    expect(await get(NAME)).not.toBeNull();
  });
  test("asks nothing for another shape of name, or without the API", async () => {
    expect(await source()("../x.webp")).toBeNull();
    expect(await source(false)(NAME)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("readLocalIcon", () => {
  test("reads a file of the right name from UPLOAD_DIR, and nothing else", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "icons-"));
    process.env.UPLOAD_DIR = root;
    try {
      await mkdir(path.join(root, "game-icons"));
      await writeFile(path.join(root, "game-icons", NAME), "x");
      await writeFile(path.join(root, "secret.webp"), "no");
      expect((await readLocalIcon(NAME))?.toString()).toBe("x");
      expect([await readLocalIcon("icon-none-0a1b2c3d.webp"), await readLocalIcon("../secret.webp")]).toEqual([null, null]);
    } finally {
      delete process.env.UPLOAD_DIR;
      await rm(root, { recursive: true, force: true });
    }
  });
});
