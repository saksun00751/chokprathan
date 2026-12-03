import { describe, expect, test } from "vitest";
import { byPopularity, lobbySections, searchProviders } from "./game-lobby";

const p = (id: string, group: "slot" | "casino" | "sport" | "other", games: number, name = id) => ({ id, name, group, games });

describe("byPopularity", () => {
  test("most games first, ties keep the order they came in", () => {
    const list = [p("B", "slot", 5), p("A", "slot", 9), p("D", "slot", 5), p("C", "slot", 5)];
    expect(byPopularity(list).map((x) => x.id)).toEqual(["A", "B", "D", "C"]);
    expect(list[0].id).toBe("B");
  });
});

describe("lobbySections", () => {
  test("sections follow the group order, skip empty groups and cap their items", () => {
    const list = [p("W", "sport", 1), ...Array.from({ length: 10 }, (_, i) => p(`S${i}`, "slot", 10 - i))];
    const sections = lobbySections(list, 8);
    expect(sections.map((s) => [s.group, s.total, s.items.length, s.more])).toEqual([
      ["slot", 10, 8, true],
      ["sport", 1, 1, false],
    ]);
    expect(sections[0].items[0].id).toBe("S0");
  });
});

describe("searchProviders", () => {
  const list = [p("PGSOFT", "slot", 1, "PG Soft"), p("AMBGAMING", "slot", 1, "SpinGo")];
  test("matches name or id, trimmed and case-insensitive", () => {
    expect(searchProviders(list, "  pg so ").map((x) => x.id)).toEqual(["PGSOFT"]);
    expect(searchProviders(list, "ambg").map((x) => x.id)).toEqual(["AMBGAMING"]);
    expect(searchProviders(list, "zzz")).toEqual([]);
  });
  test("a blank search keeps everything", () => {
    expect(searchProviders(list, "   ")).toHaveLength(2);
  });
});
