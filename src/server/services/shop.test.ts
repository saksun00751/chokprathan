import { beforeEach, describe, expect, test } from "vitest";
import { DEFAULT_ACTIVITIES, type ShopSettings } from "@/domain/activities";
import { q1, run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { movePoints } from "./points";
import { setSetting } from "./settings";
import { redeem } from "./shop";
import { move } from "./wallet";

const now = Date.UTC(2026, 11, 3, 5, 0);
const shop: ShopSettings = { ...DEFAULT_ACTIVITIES.shop, enabled: true, turnoverX: 2 };
const open = (patch: Partial<ShopSettings> = {}) => setSetting("activities", { ...DEFAULT_ACTIVITIES, shop: { ...shop, ...patch } }, now);
const ask = (requestId: string) => ({ itemId: "p50", points: 50, credit: 30_00, requestId });

async function member(phone: string, points = 120, deposit = 100_00) {
  const id = (
    await run("INSERT INTO users (phone, password_hash, name, ref_code, created_at) VALUES (?, 'x', 'ทดสอบ', ?, ?)", phone, `R${phone.slice(-6)}`, now)
  ).lastId;
  if (points > 0) await movePoints(id, points, "adjust", { note: "ทดสอบ", now });
  if (deposit > 0) await move(id, "balance", deposit, "deposit", { now });
  return id;
}

const wallet = async (id: number) =>
  (await q1<{ balance: number; turnover_required: number }>("SELECT balance, turnover_required FROM users WHERE id = ?", id))!;

describe.skipIf(!hasTestDb)("point shop on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
    await open();
  });

  test("takes the points and pays the credit with its turnover", async () => {
    const id = await member("0811111111");
    expect(await redeem(id, ask("request0001"), now)).toEqual({ ok: true, credit: 30_00, points: 70 });
    expect(await wallet(id)).toEqual({ balance: 130_00, turnover_required: 60_00 });
  });

  test("the same request sent twice, even at once, pays once", async () => {
    const id = await member("0822222222");
    const both = await Promise.all([redeem(id, ask("request0002"), now), redeem(id, ask("request0002"), now)]);
    expect(both.every((r) => r.ok)).toBe(true);
    expect(await wallet(id)).toEqual({ balance: 130_00, turnover_required: 60_00 });
  });

  test("two members at once cannot pass the day's budget", async () => {
    await open({ dailyBudget: 30_00 });
    const a = await member("0833333333");
    const b = await member("0844444444");
    const both = await Promise.all([redeem(a, ask("request0003"), now), redeem(b, ask("request0004"), now)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.find((r) => !r.ok)).toEqual({ ok: false, error: "budget" });
  });

  test("refuses a price that changed, a poor member, and a shop that is off", async () => {
    const id = await member("0855555555", 10);
    expect(await redeem(id, { ...ask("request0005"), credit: 40_00 }, now)).toEqual({ ok: false, error: "changed" });
    expect(await redeem(id, ask("request0006"), now)).toEqual({ ok: false, error: "points" });
    await open({ enabled: false });
    expect(await redeem(id, ask("request0007"), now)).toEqual({ ok: false, error: "off" });
  });
});
