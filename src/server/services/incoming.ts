import "server-only";
import { q1 } from "@/server/db";

/**
 * Money that came into a member's main wallet since `since` (satang): approved deposits and credit
 * added by staff; bonuses do not count. What the deposit condition of an activity looks at.
 */
export async function incomingSince(userId: number, since: number): Promise<number> {
  const row = await q1<{ s: number | null }>(
    "SELECT SUM(amount) AS s FROM transactions WHERE user_id = ? AND created_at >= ? AND wallet = 'balance' AND type IN ('deposit','adjust') AND amount > 0",
    userId,
    since,
  );
  return Number(row?.s ?? 0);
}
