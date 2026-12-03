import { beforeEach, describe, expect, test } from "vitest";
import { DEFAULT_ACTIVITIES } from "@/domain/activities";
import { q1, run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { checkIn, checkinState } from "./checkin";
import { setSetting } from "./settings";
import { move } from "./wallet";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 3, 5, 0);
const settings = { ...DEFAULT_ACTIVITIES.checkin, enabled: true };

async function member(phone: string, deposit = 0, at = now) {
  const id = (
    await run("INSERT INTO users (phone, password_hash, name, ref_code, created_at) VALUES (?, 'x', 'ทดสอบ', ?, ?)", phone, `R${phone.slice(-6)}`, now)
  ).lastId;
  if (deposit > 0) await move(id, "balance", deposit, "deposit", { now: at });
  return id;
}

describe.skipIf(!hasTestDb)("daily check-in on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
    await setSetting("activities", { ...DEFAULT_ACTIVITIES, checkin: settings }, now);
  });

  test("pays the day's points once, then moves along the streak", async () => {
    const id = await member("0811111111", 300_00);
    expect(await checkIn(id, now)).toEqual({ ok: true, day: 1, earned: 1, points: 1 });
    expect(await checkIn(id, now + 1000)).toEqual({ ok: false, error: "already" });
    expect(await checkIn(id, now + DAY)).toEqual({ ok: true, day: 2, earned: 1, points: 2 });
    expect((await checkIn(id, now + 3 * DAY)) as { day: number }).toMatchObject({ day: 1 });
  });

  test("two taps at once pay once", async () => {
    const id = await member("0822222222", 300_00);
    const both = await Promise.all([checkIn(id, now), checkIn(id, now)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(Number((await q1<{ points: number }>("SELECT points FROM member_points WHERE user_id = ?", id))!.points)).toBe(1);
  });

  test("needs enough money in during the window", async () => {
    const little = await member("0833333333", 299_00);
    const old = await member("0844444444", 500_00, now - 7 * DAY);
    expect(await checkIn(little, now)).toEqual({ ok: false, error: "deposit" });
    expect(await checkIn(old, now)).toEqual({ ok: false, error: "deposit" });
    expect(await checkinState(little, settings, now)).toEqual({ ready: true, claimed: false, day: 1, deposited: 299_00 });
  });

  test("with the deposit condition off, a member who never deposited may check in", async () => {
    await setSetting("activities", { ...DEFAULT_ACTIVITIES, checkin: { ...settings, requireDeposit: false } }, now);
    expect(await checkIn(await member("0866666666"), now)).toEqual({ ok: true, day: 1, earned: 1, points: 1 });
  });

  test("off means off", async () => {
    await setSetting("activities", DEFAULT_ACTIVITIES, now);
    expect(await checkIn(await member("0855555555", 300_00), now)).toEqual({ ok: false, error: "off" });
  });
});
