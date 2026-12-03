"use server";

import { refresh } from "next/cache";
import type { Dict } from "@/i18n/dictionaries";
import { formatBaht } from "@/core/rules/money";
import { fmt } from "@/i18n/format";
import { errorsT } from "@/i18n/server";
import type { ActionResult } from "@/lib/action";
import { placeGuess, spinWheel, type PlayError } from "@/server/services/activities";
import { checkIn, type CheckinError } from "@/server/services/checkin";
import { limitLocal } from "@/server/services/ratelimit";
import { redeem, type RedeemError, type RedeemRequest } from "@/server/services/shop";
import { getViewer } from "@/server/session";

async function member() {
  const viewer = await getViewer();
  return viewer && viewer.role === "member" ? viewer : null;
}

function playMessage(e: Dict["errors"], code: PlayError): string {
  const m: Record<PlayError, string> = {
    off: e.activities.off,
    points: e.activities.points,
    limit: e.activities.limit,
    budget: e.activities.budget,
    round: e.activities.round,
    number: e.activities.number,
    taken: e.activities.taken,
    max: e.activities.max,
    blocked: e.auth.accountBlocked,
    notReady: e.activities.notReady,
  };
  return m[code];
}

/**
 * Spin the lucky wheel. The page is not refreshed here: the wheel animates first, then the screen
 * refreshes its balances, so the result is not given away before the wheel stops.
 */
export async function spinWheelAction(): Promise<ActionResult<{ slot: number; prize: number; points: number; spinsLeft: number | null }>> {
  const e = await errorsT();
  const viewer = await member();
  if (!viewer) return { ok: false, error: e.generic.memberOnly };
  if (!limitLocal(`wheel:${viewer.id}`, 6, 10_000).ok) return { ok: false, error: e.generic.tooFast };
  const r = await spinWheel(viewer.id);
  if (!r.ok) return { ok: false, error: playMessage(e, r.error) };
  return { ok: true, data: { slot: r.slot, prize: r.prize, points: r.points, spinsLeft: r.spinsLeft } };
}

/** Guess the bottom two digits of an open round. */
export async function placeGuessAction(roundId: number, number: string): Promise<ActionResult<{ points: number }>> {
  const e = await errorsT();
  const viewer = await member();
  if (!viewer) return { ok: false, error: e.generic.memberOnly };
  if (!limitLocal(`guess:${viewer.id}`, 10, 10_000).ok) return { ok: false, error: e.generic.tooFast };
  if (!Number.isInteger(roundId) || roundId <= 0) return { ok: false, error: e.activities.round };
  const r = await placeGuess(viewer.id, roundId, String(number ?? ""));
  if (!r.ok) return { ok: false, error: playMessage(e, r.error) };
  refresh();
  return { ok: true, message: e.activities.guessed, data: { points: r.points } };
}

/** Today's check-in. */
export async function checkInAction(): Promise<ActionResult> {
  const e = await errorsT();
  const viewer = await member();
  if (!viewer) return { ok: false, error: e.generic.memberOnly };
  if (!limitLocal(`checkin:${viewer.id}`, 5, 10_000).ok) return { ok: false, error: e.generic.tooFast };
  const r = await checkIn(viewer.id);
  if (!r.ok) {
    const m: Record<CheckinError, string> = {
      off: e.activities.off,
      already: e.activities.checkinAlready,
      deposit: e.activities.checkinDeposit,
      blocked: e.auth.accountBlocked,
      notReady: e.activities.notReady,
    };
    return { ok: false, error: m[r.error] };
  }
  refresh();
  return { ok: true, message: fmt(e.activities.checkedIn, { n: r.earned }) };
}

/** Exchange points for a package's credit. Refreshes either way, so a refused screen shows why. */
export async function redeemAction(input: RedeemRequest): Promise<ActionResult> {
  const e = await errorsT();
  const viewer = await member();
  if (!viewer) return { ok: false, error: e.generic.memberOnly };
  if (!limitLocal(`redeem:${viewer.id}`, 5, 10_000).ok) return { ok: false, error: e.generic.tooFast };
  const r = await redeem(viewer.id, {
    itemId: String(input?.itemId ?? ""),
    points: Number(input?.points),
    credit: Number(input?.credit),
    requestId: String(input?.requestId ?? ""),
  });
  refresh();
  if (!r.ok) {
    const m: Record<RedeemError, string> = {
      off: e.activities.off,
      blocked: e.auth.accountBlocked,
      changed: e.activities.shopChanged,
      request: e.generic.tooFast,
      notReady: e.activities.notReady,
      deposit: e.activities.shopDeposit,
      limit: e.activities.shopLimit,
      stock: e.activities.shopStock,
      budget: e.activities.budget,
      points: e.activities.points,
    };
    return { ok: false, error: m[r.error] };
  }
  return { ok: true, message: fmt(e.activities.redeemed, { amount: formatBaht(r.credit) }) };
}
