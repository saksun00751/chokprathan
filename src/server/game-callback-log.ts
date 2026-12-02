import "server-only";
import { userIdOf } from "@/domain/game-products";
import { ambPrefix } from "@/server/amb";
import { COLL, mongoDb } from "@/server/mongo";

/**
 * What the game aggregator called us with and what we answered, for tracing a player's round. Kept in
 * MongoDB only (the money records are game_txns / game_moves in MariaDB): without MongoDB nothing is
 * stored, and unsuccessful answers still show in the server log. Writing never fails a callback.
 */

export type Refusal = "action" | "noKey" | "ip" | "signature" | "body";

export interface CallbackLog {
  action: string;
  body: unknown;
  status: number;
  /** why the route turned the call away; null when it reached the game rules */
  refused: Refusal | null;
  signed: boolean;
  ip: string | null;
  response: Record<string, unknown> | null;
  ms: number;
  at: number;
}

const MAX_BODY = 20_000;
const SECRET = /token|signature|secret|password|key/i;
/** Refused calls prove nothing about the caller: only so many a minute are kept (per process). */
const REFUSED_PER_MINUTE = 30;

const text = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function callbackDoc(e: CallbackLog, prefix: string) {
  const b = (typeof e.body === "object" && e.body !== null ? e.body : {}) as Record<string, unknown>;
  const username = text(b.username, 40);
  // The body of a refused call is whatever a stranger sent: not kept.
  const full = e.refused || e.body == null ? null : JSON.stringify(e.body, (k, v) => (SECRET.test(k) ? "***" : v));
  const tooBig = full !== null && full.length > MAX_BODY;
  return {
    at: e.at,
    atDate: new Date(e.at),
    action: e.action.slice(0, 40),
    productId: text(b.productId, 40),
    username,
    userId: username ? userIdOf(prefix, username) : null,
    requestId: text(b.id, 80),
    status: e.status,
    refused: e.refused,
    signed: e.signed,
    ip: e.ip,
    balanceBefore: num(e.response?.balanceBefore),
    balanceAfter: num(e.response?.balanceAfter ?? e.response?.balance),
    ms: e.ms,
    body: tooBig ? null : full,
    bodyOmitted: tooBig,
  };
}

const refusals = { minute: 0, n: 0 };

export async function writeCallbackLog(e: CallbackLog): Promise<void> {
  // The aggregator asks for balances constantly: only a check that went wrong says anything.
  if (e.action === "checkBalance" && e.status === 0 && !e.refused) return;
  try {
    if (e.refused) {
      const minute = Math.floor(e.at / 60_000);
      if (minute !== refusals.minute) Object.assign(refusals, { minute, n: 0 });
      if (++refusals.n > REFUSED_PER_MINUTE) return;
    }
    const doc = callbackDoc(e, ambPrefix());
    // JSON.stringify keeps a caller's line breaks out of the server log.
    if (doc.status !== 0)
      console.warn(`[amb] ${JSON.stringify(`${doc.action} ${doc.productId ?? "-"} ${doc.username ?? "-"} ${doc.status} ${doc.refused ?? ""}`.trim()).slice(1, -1)} from ${doc.ip ?? "?"}`);
    const db = await mongoDb();
    if (db) await db.collection(COLL.gameCallbacks).insertOne(doc);
  } catch (error) {
    console.warn("[amb] callback log not written:", error instanceof Error ? error.name : "error");
  }
}
