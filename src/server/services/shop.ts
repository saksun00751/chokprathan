import "server-only";
import { dayKey } from "@/core/rules/time";
import { checkinSince, redeemBlock, type RedeemBlock, type ShopSettings } from "@/domain/activities";
import { q, q1, run, tx } from "@/server/db";
import { isBlocked, memberIdentity } from "./blocklist";
import { incomingSince } from "./incoming";
import { movePoints } from "./points";
import { getSetting } from "./settings";
import { move } from "./wallet";

/**
 * The point shop (rules in src/domain/activities.ts): points exchanged for credit, paid at once.
 * Every redemption first locks the day's row in shop_days, so they run one at a time and the day's
 * budget and each package's stock cannot be passed.
 */

export type RedeemError = "off" | "blocked" | "changed" | "request" | "notReady" | RedeemBlock["code"];

/** No table yet (before migration 22), or no grant on it yet. */
const NOT_READY = new Set([1146, 1142]);
const errno = (error: unknown) => (error as { errno?: number }).errno ?? 0;

class Refusal extends Error {
  constructor(readonly code: RedeemError) {
    super(code);
  }
}

export interface ShopDay {
  /** satang the whole shop paid today */
  paidToday: number;
  /** redemptions today per package id, all members */
  sold: Record<string, number>;
}

export interface MyShop {
  points: number;
  mineToday: number;
  /** satang that came in during the deposit window; 0 when not asked for */
  deposited: number;
  history: { id: number; points: number; credit: number; createdAt: number }[];
}

async function dayFacts(today: string): Promise<ShopDay> {
  const rows = await q<{ item_id: string; n: number; credit: number }>(
    "SELECT item_id, COUNT(*) AS n, SUM(credit) AS credit FROM member_redemptions WHERE day_key = ? GROUP BY item_id",
    today,
  );
  return {
    paidToday: rows.reduce((s, r) => s + Number(r.credit), 0),
    sold: Object.fromEntries(rows.map((r) => [r.item_id, Number(r.n)])),
  };
}

async function memberFacts(userId: number, shop: ShopSettings, now: number) {
  const mine = await q1<{ n: number }>("SELECT COUNT(*) AS n FROM member_redemptions WHERE user_id = ? AND day_key = ?", userId, dayKey(now));
  const deposited = shop.requireDeposit ? await incomingSince(userId, checkinSince(now, shop.withinDays)) : 0;
  return { mineToday: Number(mine?.n ?? 0), deposited };
}

const pointsOf = async (userId: number, lock = false) =>
  Number((await q1<{ points: number }>(`SELECT points FROM member_points WHERE user_id = ?${lock ? " FOR UPDATE" : ""}`, userId))?.points ?? 0);

/** What the shop page shows; null before the database is ready. `userId` null = signed out. */
export async function shopState(userId: number | null, shop: ShopSettings, now = Date.now()): Promise<{ day: ShopDay; me: MyShop | null } | null> {
  try {
    const day = await dayFacts(dayKey(now));
    if (userId === null) return { day, me: null };
    const [facts, points, history] = await Promise.all([
      memberFacts(userId, shop, now),
      pointsOf(userId),
      q<{ id: number; points: number; credit: number; created_at: number }>(
        "SELECT id, points, credit, created_at FROM member_redemptions WHERE user_id = ? ORDER BY id DESC LIMIT 5",
        userId,
      ),
    ]);
    return {
      day,
      me: { ...facts, points, history: history.map((h) => ({ id: Number(h.id), points: Number(h.points), credit: Number(h.credit), createdAt: h.created_at })) },
    };
  } catch (error) {
    if (NOT_READY.has(errno(error))) return null;
    throw error;
  }
}

export interface RedeemRequest {
  itemId: string;
  /** the price the member saw; a package edited meanwhile is refused */
  points: number;
  credit: number;
  /** made by the screen when the member opens the confirmation */
  requestId: string;
}

export type RedeemResult = { ok: true; credit: number; points: number } | { ok: false; error: RedeemError };

export async function redeem(userId: number, req: RedeemRequest, now = Date.now()): Promise<RedeemResult> {
  if (!/^[a-z0-9]{8,40}$/.test(req.requestId)) return { ok: false, error: "request" };
  const { shop } = await getSetting("activities");
  try {
    const who = await memberIdentity(userId);
    if (!who || (await isBlocked(who))) return { ok: false, error: "blocked" };
    const today = dayKey(now);
    // Outside the transaction: inserting an existing key inside it would take a shared lock that two
    // redemptions then both try to upgrade.
    await run("INSERT IGNORE INTO shop_days (day_key) VALUES (?)", today);
    return await tx(async () => {
      // The first read of the transaction, so everything read after it includes earlier redemptions.
      await q1("SELECT day_key FROM shop_days WHERE day_key = ? FOR UPDATE", today);
      const before = await q1<{ credit: number }>("SELECT credit FROM member_redemptions WHERE user_id = ? AND request_id = ?", userId, req.requestId);
      if (before) return { ok: true as const, credit: Number(before.credit), points: await pointsOf(userId) };
      if (!shop.enabled) throw new Refusal("off");
      const item = shop.items.find((i) => i.id === req.itemId);
      if (!item?.active || item.points !== req.points || item.credit !== req.credit) throw new Refusal("changed");
      const points = await pointsOf(userId, true);
      const day = await dayFacts(today);
      const block = redeemBlock(shop, item, {
        points,
        soldToday: day.sold[item.id] ?? 0,
        paidToday: day.paidToday,
        ...(await memberFacts(userId, shop, now)),
      });
      if (block) throw new Refusal(block.code);
      const id = (
        await run(
          `INSERT INTO member_redemptions (user_id, request_id, item_id, day_key, points, credit, turnover_x, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          userId,
          req.requestId,
          item.id,
          today,
          item.points,
          item.credit,
          shop.turnoverX,
          now,
        )
      ).lastId;
      const ref = `RD${String(id).padStart(6, "0")}`;
      const left = await movePoints(userId, -item.points, "redeem", { ref, now });
      await move(userId, "balance", item.credit, "game", { ref, note: "แลกแต้ม", now });
      if (shop.turnoverX > 0) await run("UPDATE users SET turnover_required = turnover_required + ? WHERE id = ?", item.credit * shop.turnoverX, userId);
      return { ok: true as const, credit: item.credit, points: left };
    });
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, error: error.code };
    if (NOT_READY.has(errno(error))) return { ok: false, error: "notReady" };
    throw error;
  }
}
