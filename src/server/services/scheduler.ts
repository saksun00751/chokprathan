import "server-only";
import { hostname } from "node:os";
import { outsideTx, run, withLock } from "@/server/db";
import { archiveOldGames } from "./game-archive";
import { closeGameDay } from "./games";
import { dayKey, dayStartMs } from "@/core/rules/time";
import { pruneSessions } from "./auth";
import { pruneRateLimits } from "./ratelimit";

/**
 * Background work the member site still owns: clean up old sessions and rate-limit rows, and close
 * yesterday's games. Rounds, results, settlement, deposit expiry, the audit chain, the report
 * summaries and the game catalog are run by the back-office app's scheduler (its own lock,
 * `chokprathan-admin:scheduler`). Every app instance runs the timer, but a MariaDB named lock lets
 * only one of them do the work at a time.
 */
type State = {
  timer?: ReturnType<typeof setInterval>;
  lastTick: number;
  lastPrune: number;
  lastGameClose?: number;
  nextArchive?: number;
  ticking: boolean;
};
const state = ((globalThis as unknown as { __chokprathanScheduler?: State }).__chokprathanScheduler ??= {
  lastTick: 0,
  lastPrune: 0,
  ticking: false,
});

const TICK_MS = 20_000;
const PRUNE_EVERY = 60 * 60_000;

export async function tick(now = Date.now()) {
  if (state.ticking) return;
  state.ticking = true;
  try {
    const r = await withLock("chokprathan:scheduler", async () => {
      if (now - state.lastPrune > PRUNE_EVERY) {
        await pruneSessions(now);
        await pruneRateLimits(now);
        state.lastPrune = now;
      }
      // Its own heartbeat row: 'scheduler' belongs to the back-office scheduler (rounds and payouts),
      // whose health checks must not be masked by this one.
      await run(
        "INSERT INTO system_status (name, `value`, updated_at) VALUES ('member_scheduler', ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`), updated_at = VALUES(updated_at)",
        JSON.stringify({ host: hostname(), pid: process.pid }),
        now,
      );
    });
    if (r.ran) state.lastTick = now;
  } finally {
    state.ticking = false;
  }
  void closeYesterdayGames(now);
  void archiveGames(now);
}

/** Half an hour after midnight (Bangkok), yesterday's games are closed and their cashback paid. */
async function closeYesterdayGames(now: number) {
  if (now - (state.lastGameClose ?? 0) < 10 * 60_000) return;
  const today = dayKey(now);
  if (now - dayStartMs(today) < 30 * 60_000) return;
  state.lastGameClose = now;
  try {
    await withLock("chokprathan:game-day", () => closeGameDay(dayKey(dayStartMs(today) - 1), now));
  } catch (error) {
    console.error("[scheduler] closing the game day failed:", error instanceof Error ? error.message : error);
  }
}

/** Once a day, move old game records out of MariaDB; sooner again while a backlog remains. */
async function archiveGames(now: number) {
  if (now < (state.nextArchive ?? 0)) return;
  state.nextArchive = now + 10 * 60_000;
  try {
    const r = await withLock("chokprathan:game-archive", () => archiveOldGames(now));
    if (!r.ran) return;
    if (r.value.txns > 0) console.info(`[scheduler] archived ${r.value.txns} game transactions and ${r.value.moves} moves`);
    if (!r.value.more) state.nextArchive = now + 24 * 60 * 60_000;
  } catch (error) {
    console.error("[scheduler] archiving games failed:", error instanceof Error ? error.message : error);
  }
}

/** Start the timer once per process (called from instrumentation at server start). */
export function startScheduler() {
  if (state.timer || process.env.SCHEDULER === "off") return;
  // Never inherit a request's transaction context.
  outsideTx(() => {
    state.timer = setInterval(() => {
      tick().catch((error) => console.error("[scheduler] tick failed", error));
    }, TICK_MS);
    state.timer.unref?.();
    tick().catch((error) => console.error("[scheduler] first tick failed", error));
  });
}

export const schedulerState = () => ({ running: !!state.timer, lastTick: state.lastTick });
