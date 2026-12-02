import "server-only";
import { q, q1, run, tx } from "@/server/db";
import { COLL, mongoConfigured, mongoDb } from "@/server/mongo";

/**
 * Keeps the game records in MariaDB from growing for ever: finished rounds untouched for 90 days are
 * copied to MongoDB (kept 2 years), read back, and only then deleted. Their transaction ids stay in
 * game_txn_archived, so the aggregator sending one again is still refused. A round moves whole or not
 * at all; one still open, recently changed, or owing a shortfall stays. Callbacks never read MongoDB.
 * Off without MongoDB, with GAME_ARCHIVE=off, or with the scheduler off.
 */

const DAY = 86_400_000;
export const KEEP_MS = 90 * DAY;
const ARCHIVE_SECONDS = 730 * 86_400;
const BATCH = 1_000;
const BUDGET_MS = 30_000;
const FINAL = ["SETTLED", "REFUND", "REJECT", "VOID", "TIPS", "DEBIT", "CREDIT"];

export interface ArchiveTxn {
  id: number;
  user_id: number;
  product_id: string;
  txn_id: string;
  round_id: string | null;
  status: string;
  created_at: number;
  updated_at: number;
}

export interface ArchiveMove {
  id: number;
  user_id: number;
  product_id: string;
  txn_id: string;
  shortfall: number;
  created_at: number;
}

type Chosen = { txns: ArchiveTxn[]; moves: ArchiveMove[] };

/** A missing or empty round id is no round, as in the callback rules. */
const roundKey = (t: ArchiveTxn) => JSON.stringify([t.user_id, t.product_id, t.round_id || t.id, !t.round_id]);
const txnKey = (t: { user_id: number; product_id: string; txn_id: string }) => JSON.stringify([t.user_id, t.product_id, t.txn_id]);

/** Of whole rounds and their moves, those that may leave MariaDB. */
export function archivable(txns: ArchiveTxn[], moves: ArchiveMove[], cutoff: number): Chosen {
  const rounds = new Map<string, ArchiveTxn[]>();
  for (const t of txns) rounds.set(roundKey(t), [...(rounds.get(roundKey(t)) ?? []), t]);
  const movesOf = new Map<string, ArchiveMove[]>();
  for (const m of moves) movesOf.set(txnKey(m), [...(movesOf.get(txnKey(m)) ?? []), m]);
  const out: Chosen = { txns: [], moves: [] };
  for (const rows of rounds.values()) {
    const own = rows.flatMap((t) => movesOf.get(txnKey(t)) ?? []);
    const done = rows.every((t) => FINAL.includes(t.status) && Number(t.created_at) < cutoff && Number(t.updated_at) < cutoff);
    if (!done || own.some((m) => Number(m.shortfall) > 0)) continue;
    out.txns.push(...rows);
    out.moves.push(...own);
  }
  return out;
}

/** The whole rounds the seed rows belong to, and their moves. `lock` reads them for deleting. */
async function load(seeds: ArchiveTxn[], lock = false): Promise<Chosen> {
  const suffix = lock ? " FOR UPDATE" : "";
  const txns = new Map<number, ArchiveTxn>();
  const alone = seeds.filter((s) => !s.round_id).map((s) => s.id);
  if (alone.length) for (const r of await q<ArchiveTxn>(`SELECT * FROM game_txns WHERE id IN (?)${suffix}`, alone)) txns.set(r.id, r);
  const rounds = [...new Map(seeds.filter((s) => s.round_id).map((s) => [roundKey(s), s])).values()];
  for (let i = 0; i < rounds.length; i += 200) {
    const part = rounds.slice(i, i + 200);
    const where = part.map(() => "(product_id = ? AND user_id = ? AND round_id = ?)").join(" OR ");
    for (const r of await q<ArchiveTxn>(`SELECT * FROM game_txns WHERE ${where}${suffix}`, ...part.flatMap((s) => [s.product_id, s.user_id, s.round_id]))) txns.set(r.id, r);
  }
  const moves: ArchiveMove[] = [];
  const users = new Map<number, string[]>();
  for (const t of txns.values()) users.set(t.user_id, [...(users.get(t.user_id) ?? []), t.txn_id]);
  // By member, which is indexed; a transaction id alone is not.
  for (const [user, ids] of users) moves.push(...(await q<ArchiveMove>(`SELECT * FROM game_moves WHERE user_id = ? AND txn_id IN (?)${suffix}`, user, ids)));
  return { txns: [...txns.values()], moves };
}

type Mongo = NonNullable<Awaited<ReturnType<typeof mongoDb>>>;

async function ensureIndexes(db: Mongo) {
  for (const name of [COLL.gameTxnsArchive, COLL.gameMovesArchive])
    await db.collection(name).createIndexes([
      { key: { id: 1 }, unique: true },
      { key: { user_id: 1, created_at: -1 } },
      { key: { atDate: 1 }, expireAfterSeconds: ARCHIVE_SECONDS },
    ]);
}

/** Write the rows (again is harmless) and make sure MongoDB has every one of them. */
async function copy(db: Mongo, name: string, rows: { id: number; created_at: number }[]) {
  if (rows.length === 0) return;
  const coll = db.collection(name);
  await coll.bulkWrite(
    rows.map((r) => ({ replaceOne: { filter: { id: r.id }, replacement: { ...r, atDate: new Date(Number(r.created_at)) }, upsert: true } })),
    { writeConcern: { w: "majority", journal: true } },
  );
  const found = await coll.countDocuments({ id: { $in: rows.map((r) => r.id) } });
  if (found !== rows.length) throw new Error(`archive copy not verified: ${name} has ${found} of ${rows.length}`);
}

/** What a round looked like when copied: any change means it is not deleted this time. */
const fingerprint = (c: Chosen) => {
  const out = new Map<string, string>();
  const byTxn = new Map(c.txns.map((t) => [txnKey(t), roundKey(t)]));
  const parts = new Map<string, string[]>();
  for (const t of c.txns) parts.set(roundKey(t), [...(parts.get(roundKey(t)) ?? []), `t${t.id}:${t.updated_at}`]);
  for (const m of c.moves) {
    const key = byTxn.get(txnKey(m));
    if (key) parts.get(key)!.push(`m${m.id}:${m.shortfall}`);
  }
  for (const [key, list] of parts) out.set(key, list.sort().join());
  return out;
};

/** Delete one member's copied rounds, with the member locked as a callback would lock them. */
async function remove(userId: number, copied: Chosen, cutoff: number, now: number): Promise<Chosen> {
  return tx(async () => {
    await q1("SELECT id FROM users WHERE id = ? FOR UPDATE", userId);
    const fresh = await load(copied.txns, true);
    const still = archivable(fresh.txns, fresh.moves, cutoff);
    const before = fingerprint(copied);
    const after = fingerprint(still);
    const same = new Set([...after].filter(([key, print]) => before.get(key) === print).map(([key]) => key));
    const txns = still.txns.filter((t) => same.has(roundKey(t)));
    if (txns.length === 0) return { txns: [], moves: [] };
    const keys = new Set(txns.map(txnKey));
    const moves = still.moves.filter((m) => keys.has(txnKey(m)));
    await run(
      `INSERT IGNORE INTO game_txn_archived (product_id, txn_id, archived_at) VALUES ${txns.map(() => "(?, ?, ?)").join(", ")}`,
      ...txns.flatMap((t) => [t.product_id, t.txn_id, now]),
    );
    if (moves.length) await run("DELETE FROM game_moves WHERE id IN (?)", moves.map((m) => m.id));
    await run("DELETE FROM game_txns WHERE id IN (?)", txns.map((t) => t.id));
    return { txns, moves };
  });
}

export interface ArchiveResult {
  txns: number;
  moves: number;
  /** stopped for time with rows possibly left */
  more: boolean;
}

export async function archiveOldGames(now = Date.now()): Promise<ArchiveResult> {
  const result: ArchiveResult = { txns: 0, moves: 0, more: false };
  if (process.env.GAME_ARCHIVE === "off" || !mongoConfigured()) return result;
  const db = await mongoDb();
  if (!db) return result;
  // Fails before anything moves when the table or the grant is missing.
  await q("SELECT 1 FROM game_txn_archived LIMIT 1");
  await ensureIndexes(db);
  const cutoff = now - KEEP_MS;
  const started = performance.now();
  let at = 0;
  let id = 0;
  for (;;) {
    // created_at <= updated_at, so bounding by the indexed column loses nothing.
    const seeds = await q<ArchiveTxn>(
      `SELECT * FROM game_txns WHERE created_at < ? AND updated_at < ? AND status IN (?) AND (created_at > ? OR (created_at = ? AND id > ?))
       ORDER BY created_at, id LIMIT ?`,
      cutoff,
      cutoff,
      FINAL,
      at,
      at,
      id,
      BATCH,
    );
    if (seeds.length === 0) return result;
    ({ created_at: at, id } = seeds[seeds.length - 1]);
    const whole = await load(seeds);
    const chosen = archivable(whole.txns, whole.moves, cutoff);
    if (chosen.txns.length > 0) {
      await copy(db, COLL.gameTxnsArchive, chosen.txns);
      await copy(db, COLL.gameMovesArchive, chosen.moves);
      for (const user of new Set(chosen.txns.map((t) => t.user_id))) {
        const own = { txns: chosen.txns.filter((t) => t.user_id === user), moves: chosen.moves.filter((m) => m.user_id === user) };
        const gone = await remove(user, own, cutoff, now);
        result.txns += gone.txns.length;
        result.moves += gone.moves.length;
      }
    }
    if (performance.now() - started > BUDGET_MS) return { ...result, more: true };
  }
}

/** No table yet (or no grant on it) means nothing was ever archived: the archiver needs both. */
const UNAVAILABLE = new Set([1146, 1142]);

export async function wasArchived(productId: string, txnId: string): Promise<boolean> {
  try {
    return !!(await q1("SELECT 1 AS n FROM game_txn_archived WHERE product_id = ? AND txn_id = ?", productId, txnId));
  } catch (error) {
    if (UNAVAILABLE.has((error as { errno?: number }).errno ?? 0)) return false;
    throw error;
  }
}
