import { beforeEach, describe, expect, test, vi } from "vitest";
import { archivable, archiveOldGames, type ArchiveMove, type ArchiveTxn } from "./game-archive";
import { handleCallback } from "./games";

const DAY = 86_400_000;
const NOW = 200 * DAY;
const OLD = NOW - 100 * DAY;
const CUTOFF = NOW - 90 * DAY;

const t = (id: number, over: Partial<ArchiveTxn> = {}): ArchiveTxn => ({
  id, user_id: 7, product_id: "PGSOFT", txn_id: `T${id}`, round_id: `R${id}`, status: "SETTLED", created_at: OLD, updated_at: OLD, ...over,
});
const mv = (id: number, txn: string, over: Partial<ArchiveMove> = {}): ArchiveMove => ({
  id, user_id: 7, product_id: "PGSOFT", txn_id: txn, shortfall: 0, created_at: OLD, ...over,
});

describe("what may leave MariaDB", () => {
  test("a finished, old round goes with its moves", () => {
    const r = archivable([t(1), t(2, { round_id: "R1" })], [mv(10, "T1"), mv(11, "T2"), mv(12, "T9"), mv(13, "T1", { product_id: "JILI" })], CUTOFF);
    expect([r.txns.map((x) => x.id), r.moves.map((x) => x.id)]).toEqual([[1, 2], [10, 11]]);
  });

  test("a round stays whole while any of it is open, recent, or still owes money", () => {
    const rows = [
      t(1), t(2, { round_id: "R1", status: "OPEN" }),
      t(3), t(4, { round_id: "R3", updated_at: NOW }),
      t(5), t(6, { round_id: "R5" }),
      t(7, { status: "WAITING" }),
    ];
    expect(archivable(rows, [mv(10, "T6", { shortfall: 500 })], CUTOFF)).toEqual({ txns: [], moves: [] });
  });

  test("rows without a round are judged alone; members and products never share a round", () => {
    const rows = [t(1, { round_id: null }), t(2, { round_id: null, status: "OPEN" }), t(3, { round_id: "X" }), t(4, { round_id: "X", user_id: 8, status: "OPEN" }), t(5, { round_id: "X", product_id: "JILI", status: "OPEN" })];
    expect(archivable(rows, [], CUTOFF).txns.map((x) => x.id)).toEqual([1, 3]);
  });
});

describe("an empty round id", () => {
  test("is no round at all: each row is judged alone", () => {
    expect(archivable([t(1, { round_id: "" }), t(2, { round_id: "", status: "OPEN" })], [], CUTOFF).txns.map((x) => x.id)).toEqual([1]);
  });
});

const db = vi.hoisted(() => ({ q: vi.fn(), q1: vi.fn(), run: vi.fn(), insertMany: vi.fn(), tx: vi.fn(async (fn: () => unknown) => fn()) }));
vi.mock("@/server/db", async (original) => ({ ...(await original<typeof import("@/server/db")>()), ...db }));
const mongo = vi.hoisted(() => ({ db: vi.fn(), configured: vi.fn(() => true), written: new Map<string, number>(), lose: false }));
vi.mock("@/server/mongo", async (original) => ({ ...(await original<typeof import("@/server/mongo")>()), mongoDb: mongo.db, mongoConfigured: mongo.configured }));
vi.mock("./blocklist", () => ({ isBlocked: async () => false }));

const fakeMongo = {
  collection: (name: string) => ({
    createIndexes: async () => {},
    bulkWrite: async (ops: unknown[]) => void mongo.written.set(name, ops.length),
    countDocuments: async () => (mongo.lose ? 0 : (mongo.written.get(name) ?? 0)),
  }),
};

describe("archiving old games", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    mongo.written.clear();
    mongo.lose = false;
    mongo.configured.mockReturnValue(true);
    mongo.db.mockResolvedValue(fakeMongo);
    let seeded = false;
    db.run.mockReset().mockResolvedValue({ changes: 1, lastId: 1 });
    db.q1.mockReset().mockResolvedValue(undefined);
    db.q.mockReset().mockImplementation(async (sql: string) => {
      if (sql.includes("FROM game_txn_archived")) return [];
      if (sql.includes("ORDER BY created_at, id")) return seeded ? [] : ((seeded = true), [t(1)]);
      if (sql.includes("FROM game_txns")) return [t(1)];
      if (sql.includes("FROM game_moves")) return [mv(10, "T1")];
      return [];
    });
  });
  const writes = () => db.run.mock.calls.map(([sql]) => String(sql).split(" ").slice(0, 3).join(" "));

  test("copies first, then remembers the ids and deletes", async () => {
    expect(await archiveOldGames(NOW)).toEqual({ txns: 1, moves: 1, more: false });
    expect([mongo.written.get("game_txns_archive"), mongo.written.get("game_moves_archive")]).toEqual([1, 1]);
    expect(writes()).toEqual(["INSERT IGNORE INTO", "DELETE FROM game_moves", "DELETE FROM game_txns"]);
  });

  test("deletes nothing when the copy cannot be read back", async () => {
    mongo.lose = true;
    await expect(archiveOldGames(NOW)).rejects.toThrow("not verified");
    expect(db.run).not.toHaveBeenCalled();
  });

  test("deletes nothing when a round changed after it was copied", async () => {
    let reads = 0;
    const base = db.q.getMockImplementation()!;
    db.q.mockImplementation(async (sql: string, ...p: unknown[]) =>
      sql.includes("FROM game_txns") && !sql.includes("ORDER BY created_at, id") && ++reads > 1 ? [t(1, { updated_at: NOW })] : base(sql, ...p),
    );
    expect(await archiveOldGames(NOW)).toMatchObject({ txns: 0 });
    expect(db.run).not.toHaveBeenCalled();
  });

  test("does nothing when switched off or without MongoDB", async () => {
    vi.stubEnv("GAME_ARCHIVE", "off");
    expect(await archiveOldGames(NOW)).toMatchObject({ txns: 0 });
    vi.unstubAllEnvs();
    mongo.db.mockResolvedValue(null);
    expect(await archiveOldGames(NOW)).toMatchObject({ txns: 0 });
    expect(db.run).not.toHaveBeenCalled();
  });
});

describe("a transaction id that was archived", () => {
  test("is refused as a duplicate if the aggregator sends it again", async () => {
    db.q.mockReset().mockResolvedValue([]);
    db.run.mockReset().mockResolvedValue({ changes: 1, lastId: 1 });
    db.q1.mockReset().mockImplementation(async (sql: string) =>
      sql.includes("FROM game_txn_archived") ? { n: 1 } : { id: 7, role: "member", status: "active", balance: 100_000, phone: null, name: "x", bank_code: null, bank_account: null, bank_name: null },
    );
    const reply = await handleCallback("settleBets", { username: "cp000007", productId: "PGSOFT", txns: [{ id: "T1", isSingleState: true, betAmount: 10, payoutAmount: 50 }] });
    expect(reply.statusCode).toBe(20002);
    expect(db.run.mock.calls.some(([sql]) => String(sql).startsWith("UPDATE users"))).toBe(false);
  });
});
