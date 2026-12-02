import { beforeEach, describe, expect, test, vi } from "vitest";
import { callbackDoc, writeCallbackLog, type CallbackLog } from "./game-callback-log";

const mongo = vi.hoisted(() => ({ insert: vi.fn(), db: vi.fn() }));
vi.mock("@/server/mongo", async (original) => ({ ...(await original<typeof import("@/server/mongo")>()), mongoDb: mongo.db }));

const body = {
  id: "req-1",
  username: "cp000123",
  productId: "PGSOFT",
  sessionToken: "SECRET-TOKEN",
  txns: [{ id: "t1", status: "OPEN", betAmount: 10, nested: { apiKey: "SECRET-KEY" } }],
};
const entry = (over: Partial<CallbackLog> = {}): CallbackLog => ({
  action: "placeBets",
  body,
  status: 0,
  refused: null,
  signed: true,
  ip: "203.0.113.9",
  response: { balanceBefore: 100, balanceAfter: 90 },
  ms: 12,
  at: 1_000,
  ...over,
});

beforeEach(() => {
  vi.restoreAllMocks();
  mongo.insert.mockReset().mockResolvedValue({});
  mongo.db.mockReset().mockResolvedValue({ collection: () => ({ insertOne: mongo.insert }) });
});

describe("game callback log", () => {
  test("records who, what and the answer, without tokens or keys", () => {
    const doc = callbackDoc(entry(), "cp");
    expect(doc).toMatchObject({
      action: "placeBets", productId: "PGSOFT", username: "cp000123", userId: 123, requestId: "req-1",
      status: 0, refused: null, signed: true, ip: "203.0.113.9", balanceBefore: 100, balanceAfter: 90, ms: 12, at: 1_000, atDate: new Date(1_000),
    });
    expect(doc.body).toContain('"betAmount":10');
    expect(doc.body).not.toContain("SECRET");
  });

  test("keeps no body of a refused call, and no oversized body", () => {
    expect(callbackDoc(entry({ refused: "signature", status: 30002 }), "cp").body).toBeNull();
    const big = callbackDoc(entry({ body: { ...body, pad: "x".repeat(30_000) } }), "cp");
    expect([big.body, big.bodyOmitted]).toEqual([null, true]);
  });

  test("writes to MongoDB, and never throws when MongoDB is away or fails", async () => {
    await writeCallbackLog(entry());
    expect(mongo.insert).toHaveBeenCalledTimes(1);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mongo.db.mockResolvedValue(null);
    await expect(writeCallbackLog(entry())).resolves.toBeUndefined();
    mongo.db.mockRejectedValue(new Error("down"));
    await expect(writeCallbackLog(entry())).resolves.toBeUndefined();
  });

  test("says every unsuccessful answer in the server log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await writeCallbackLog(entry());
    expect(warn).not.toHaveBeenCalled();
    await writeCallbackLog(entry({ status: 10002 }));
    expect(String(warn.mock.calls[0])).toContain("placeBets PGSOFT cp000123 10002");
  });

  test("keeps balance checks only when they did not succeed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await writeCallbackLog(entry({ action: "checkBalance" }));
    expect(mongo.insert).not.toHaveBeenCalled();
    await writeCallbackLog(entry({ action: "checkBalance", status: 10001 }));
    expect(mongo.insert).toHaveBeenCalledTimes(1);
  });

  test("limits how many refused calls a minute are kept, since anyone can send them", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (let i = 0; i < 100; i++) await writeCallbackLog(entry({ refused: "signature", status: 30002, at: 600_000 + i }));
    expect(mongo.insert).toHaveBeenCalledTimes(30);
    await writeCallbackLog(entry({ refused: "signature", status: 30002, at: 700_000 }));
    expect(mongo.insert).toHaveBeenCalledTimes(31);
  });
});
