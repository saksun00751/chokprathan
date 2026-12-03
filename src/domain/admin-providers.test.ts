import { describe, expect, test } from "vitest";
import { adminApiConfig, lobbyProducts, offered, parseProviders } from "./admin-providers";

const KEY = "k".repeat(32);
const provider = (id: string, over: object = {}) => ({ id, name: id, group: "slot", sort: 0, enabled: true, available: true, logo: null, icon: null, ...over });

describe("adminApiConfig", () => {
  test("needs both values", () => {
    expect([adminApiConfig(undefined, KEY), adminApiConfig("https://a.test", ""), adminApiConfig(" ", " ")]).toEqual(["unset", "unset", "unset"]);
  });
  test("takes https, or http on this machine, and builds the endpoint", () => {
    expect(adminApiConfig("https://console.example.com/", KEY)).toEqual({ url: "https://console.example.com/api/v1/game-providers", key: KEY });
    expect(adminApiConfig("http://localhost:3000", KEY)).toMatchObject({ url: "http://localhost:3000/api/v1/game-providers" });
    expect(adminApiConfig("http://127.0.0.1:5001", KEY)).toMatchObject({ key: KEY });
  });
  test("refuses plain http elsewhere, other schemes, credentials in the URL and short keys", () => {
    for (const url of ["http://console.example.com", "ftp://a.test", "not a url", "https://u:p@a.test"]) expect(adminApiConfig(url, KEY)).toBe("invalid");
    expect(adminApiConfig("https://a.test", "short")).toBe("invalid");
  });
});

describe("parseProviders", () => {
  test("reads a good answer", () => {
    const list = [provider("PGSOFT", { logo: "game-0a1b.webp", icon: "icon-pgsoft-0a1b2c3d.webp" })];
    expect(parseProviders({ providers: list })).toEqual(list);
  });
  test("takes an answer with no icon, and drops only a bad one", () => {
    const old = { ...provider("A"), icon: undefined };
    const bad = provider("B", { icon: "../x.webp" });
    expect(parseProviders({ providers: [old, bad] })?.map((p) => p.icon)).toEqual([null, null]);
  });
  test.each([
    ["not an object", null],
    ["no list", {}],
    ["an empty list", { providers: [] }],
    ["too many", { providers: Array.from({ length: 1001 }, (_, i) => provider(`P${i}`)) }],
    ["a bad id", { providers: [provider("a b")] }],
    ["a flag that is not a boolean", { providers: [provider("A", { enabled: 1 })] }],
    ["a fractional sort", { providers: [provider("A", { sort: 1.5 })] }],
    ["a logo that is a path", { providers: [provider("A", { logo: "../x.webp" })] }],
    ["one bad item among good ones", { providers: [provider("A"), { id: "B" }] }],
  ])("refuses %s", (_, body) => expect(parseProviders(body)).toBeNull());
});

const row = (product_id: string, over: object = {}) => ({ product_id, name: `db ${product_id}`, grp: "slot", games: 2, logo: null, icon: null, enabled: 1, available: 1, ...over });

describe("lobbyProducts", () => {
  test("without the API, shows what the database offers, in its order", () => {
    expect(lobbyProducts([row("B"), row("A", { enabled: 0 }), row("C", { available: 0 })], null)).toEqual([
      { product_id: "B", name: "db B", grp: "slot", games: 2, logo: null, icon: null },
    ]);
  });
  test("with the API, takes names, groups, logos, order and visibility from it, and game counts from the database", () => {
    const api = [
      provider("A", { name: "Alpha", group: "casino", sort: 2, logo: "game-a.webp", icon: "icon-a-0a1b2c3d.webp" }),
      provider("B", { name: "Beta", sort: 1 }),
      provider("C", { enabled: false }),
      provider("D"),
    ];
    expect(lobbyProducts([row("A", { enabled: 0 }), row("B"), row("C"), row("E")], api)).toEqual([
      { product_id: "B", name: "Beta", grp: "slot", games: 2, logo: null, icon: null },
      { product_id: "A", name: "Alpha", grp: "casino", games: 2, logo: "game-a.webp", icon: "icon-a-0a1b2c3d.webp" },
    ]);
  });
});

test("offered follows the API when there is an answer, else the database", () => {
  const on = { enabled: 1, available: 1 };
  expect(offered("A", on, null)).toBe(true);
  expect(offered("A", { enabled: 0, available: 1 }, null)).toBe(false);
  expect(offered("A", { enabled: 0, available: 1 }, [provider("A")])).toBe(true);
  expect(offered("A", on, [provider("A", { available: false })])).toBe(false);
  expect(offered("A", on, [provider("B")])).toBe(false);
});
