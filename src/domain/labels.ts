/** Display text for groups, statuses, and ledger types lives in the dictionaries (t.lotto). */
export type BillStatus = "pending" | "won" | "lost" | "cancelled" | "refunded";

/** A pending bill whose round already has its result: it is being checked before winnings are paid. */
export type BillShown = BillStatus | "paying";

export const shownStatus = (status: BillStatus, roundResulted: boolean): BillShown => (status === "pending" && roundResulted ? "paying" : status);

export const BILL_TONE: Record<BillShown, "brand" | "gold" | "neutral" | "warning" | "outline"> = {
  paying: "warning",
  pending: "brand",
  won: "gold",
  lost: "neutral",
  cancelled: "outline",
  refunded: "outline",
};
