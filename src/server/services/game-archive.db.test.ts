import { beforeEach, describe, expect, test, vi } from "vitest";
import { q, run } from "@/server/db";
import { hasTestDb, resetDb } from "@/test/db";
import { archiveOldGames, KEEP_MS } from "./game-archive";
import { handleCallback } from "./games";

/** The archive against a real MariaDB (disposable database); MongoDB is an in-memory stand-in. */

const mongo = vi.hoisted(() => new Map<string, Map<number, unknown>>());
vi.mock("@/server/mongo", async (original) => ({
  ...(await original<typeof import("@/server/mongo")>()),
  mongoConfigured: () => true,
  mongoDb: async () => ({
    collection: (name: string) => {
      const rows = mongo.get(name) ?? mongo.set(name, new Map()).get(name)!;
      return {
        createIndexes: async () => {},
        bulkWrite: async (ops: { replaceOne: { filter: { id: number }; replacement: unknown } }[]) => {
          for (const o of ops) rows.set(o.replaceOne.filter.id, o.replaceOne.replacement);
        },
        countDocuments: async (f: { id: { $in: number[] } }) => f.id.$in.filter((id) => rows.has(id)).length,
      };
    },
  }),
}));

const now = Date.UTC(2026, 10, 9, 5, 0);
const old = now - KEEP_MS - 86_400_000;

describe.skipIf(!hasTestDb)("game archive on MariaDB", () => {
  beforeEach(async () => {
    await resetDb();
    mongo.clear();
  });

  test("moves a finished old round, keeps open and owing ones, and still refuses the moved id", async () => {
    const user = (
      await run("INSERT INTO users (phone, password_hash, name, ref_code, balance, created_at) VALUES ('0833333333', 'x', 'ทดสอบ', 'R333333', 100000, ?)", old)
    ).lastId;
    const call = (action: Parameters<typeof handleCallback>[0], txns: object[]) =>
      handleCallback(action, { id: "r", productId: "PGSOFT", currency: "THB", username: `cp${String(user).padStart(6, "0")}`, txns }, old);
    const done = { id: "DONE", roundId: "R1", isSingleState: true, betAmount: 10, payoutAmount: 5 };
    await call("settleBets", [done]);
    await call("placeBets", [{ id: "OPEN", roundId: "R2", betAmount: 10 }]);
    await call("settleBets", [{ id: "OWES", roundId: "R3", isSingleState: true, betAmount: 10, payoutAmount: 5 }]);
    await run("UPDATE game_moves SET shortfall = 100 WHERE txn_id = 'OWES'");

    expect(await archiveOldGames(now)).toMatchObject({ txns: 1, more: false });
    expect((await q<{ txn_id: string }>("SELECT txn_id FROM game_txns ORDER BY txn_id")).map((r) => r.txn_id)).toEqual(["OPEN", "OWES"]);
    expect(await q("SELECT product_id, txn_id FROM game_txn_archived")).toEqual([{ product_id: "PGSOFT", txn_id: "DONE" }]);
    expect(await q("SELECT 1 FROM game_moves WHERE txn_id = 'DONE'")).toEqual([]);
    expect(mongo.get("game_txns_archive")!.size).toBe(1);
    expect((await call("settleBets", [done])).statusCode).toBe(20002);
  });
});
