import { createHmac } from "node:crypto";
import { beforeEach, expect, test, vi } from "vitest";
import { POST } from "./route";

const m = vi.hoisted(() => ({ log: vi.fn(), handle: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => {}, after: (fn: () => unknown) => fn() }));
vi.mock("@/server/request", () => ({ clientInfo: async () => ({ ip: "203.0.113.9", userAgent: null }) }));
vi.mock("@/server/game-callback-log", () => ({ writeCallbackLog: m.log }));
vi.mock("@/server/services/games", () => ({ isCallback: (a: string) => a === "placeBets", handleCallback: m.handle }));

const KEY = "signature-key";
const raw = JSON.stringify({ username: "cp000001", productId: "PGSOFT" });
const call = (action: string, signature: string) =>
  POST(new Request("http://x", { method: "POST", body: raw, headers: { "sapi-timestamp": "1", "sapi-signature": signature } }), {
    params: Promise.resolve({ action }),
  });
const good = createHmac("sha256", KEY).update(`${raw}.1`).digest("hex");

beforeEach(() => {
  m.log.mockReset();
  m.handle.mockReset().mockResolvedValue({ statusCode: 0, balanceBefore: 5, balanceAfter: 4 });
  vi.stubEnv("AMB_SIGNATURE_KEY", KEY);
  vi.stubEnv("AMB_CALLBACK_IPS", "");
});

test("logs an accepted callback with its answer", async () => {
  expect((await (await call("placeBets", good)).json()).statusCode).toBe(0);
  expect(m.log).toHaveBeenCalledWith(
    expect.objectContaining({ action: "placeBets", status: 0, refused: null, signed: true, ip: "203.0.113.9", body: JSON.parse(raw) }),
  );
});

test("logs why a callback was refused", async () => {
  await call("placeBets", "0".repeat(64));
  await call("nonsense", good);
  vi.stubEnv("AMB_CALLBACK_IPS", "198.51.100.1");
  await call("placeBets", good);
  vi.stubEnv("AMB_SIGNATURE_KEY", "");
  await call("placeBets", good);
  expect(m.log.mock.calls.map(([e]) => [e.refused, e.status])).toEqual([
    ["signature", 30002], ["action", 40003], ["ip", 40003], ["noKey", 40003],
  ]);
  expect(m.handle).not.toHaveBeenCalled();
});
