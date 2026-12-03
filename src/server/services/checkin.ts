import "server-only";
import { dayKey } from "@/core/rules/time";
import { checkinDay, checkinMissing, checkinSince, type CheckinSettings } from "@/domain/activities";
import { q1, run, tx } from "@/server/db";
import { isBlocked, memberIdentity } from "./blocklist";
import { movePoints } from "./points";
import { getSetting } from "./settings";

/**
 * The daily check-in (rules in src/domain/activities.ts): points for coming back each day, if the
 * settings ask for it only for members whose money came in recently. One transaction: the day's row, then its points.
 */

export type CheckinError = "off" | "already" | "deposit" | "blocked" | "notReady";

export interface CheckinState {
  ready: boolean;
  claimed: boolean;
  /** day of the streak that today is, 1 to 7 */
  day: number;
  /** satang that came in during the window */
  deposited: number;
}

/** No table yet (before migration 21), or no grant on it yet. */
const NOT_READY = new Set([1146, 1142]);
const errno = (error: unknown) => (error as { errno?: number }).errno ?? 0;

class Refusal extends Error {
  constructor(readonly code: CheckinError) {
    super(code);
  }
}

async function read(userId: number, settings: CheckinSettings, now: number) {
  const today = dayKey(now);
  const last = await q1<{ day_key: string; streak_day: number }>(
    "SELECT day_key, streak_day FROM member_checkins WHERE user_id = ? AND day_key <= ? ORDER BY day_key DESC LIMIT 1",
    userId,
    today,
  );
  // Approved deposits and credit added by staff; bonuses do not count. Not looked up when not asked for.
  const money = settings.requireDeposit
    ? await q1<{ s: number | null }>(
        "SELECT SUM(amount) AS s FROM transactions WHERE user_id = ? AND created_at >= ? AND wallet = 'balance' AND type IN ('deposit','adjust') AND amount > 0",
        userId,
        checkinSince(now, settings.withinDays),
      )
    : undefined;
  const streak = checkinDay(last ? { dayKey: last.day_key, streakDay: Number(last.streak_day) } : null, today);
  return { today, ...streak, deposited: Number(money?.s ?? 0) };
}

export async function checkinState(userId: number, settings: CheckinSettings, now = Date.now()): Promise<CheckinState> {
  try {
    const { claimed, day, deposited } = await read(userId, settings, now);
    return { ready: true, claimed, day, deposited };
  } catch (error) {
    if (NOT_READY.has(errno(error))) return { ready: false, claimed: false, day: 1, deposited: 0 };
    throw error;
  }
}

export async function checkIn(
  userId: number,
  now = Date.now(),
): Promise<{ ok: true; day: number; earned: number; points: number } | { ok: false; error: CheckinError }> {
  const { checkin } = await getSetting("activities");
  if (!checkin.enabled) return { ok: false, error: "off" };
  try {
    const who = await memberIdentity(userId);
    if (!who || (await isBlocked(who))) return { ok: false, error: "blocked" };
    return await tx(async () => {
      const s = await read(userId, checkin, now);
      if (s.claimed) throw new Refusal("already");
      if (checkinMissing(checkin, s.deposited) > 0) throw new Refusal("deposit");
      const earned = checkin.rewards[s.day - 1];
      let id: number;
      try {
        id = (
          await run(
            "INSERT INTO member_checkins (user_id, day_key, streak_day, points, created_at) VALUES (?, ?, ?, ?, ?)",
            userId,
            s.today,
            s.day,
            earned,
            now,
          )
        ).lastId;
      } catch (error) {
        if (errno(error) === 1062) throw new Refusal("already");
        throw error;
      }
      const points = await movePoints(userId, earned, "checkin", { ref: `CI${String(id).padStart(6, "0")}`, now });
      return { ok: true as const, day: s.day, earned, points };
    });
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, error: error.code };
    if (NOT_READY.has(errno(error))) return { ok: false, error: "notReady" };
    throw error;
  }
}
