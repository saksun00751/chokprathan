import { describe, expect, test } from "vitest";
import { BILL_TONE, shownStatus } from "./labels";

describe("shownStatus", () => {
  test("a pending bill whose round has its result reads paying", () => {
    expect(shownStatus("pending", true)).toBe("paying");
    expect(BILL_TONE.paying).toBe("warning");
  });
  test("everything else reads as it is", () => {
    expect(shownStatus("pending", false)).toBe("pending");
    for (const s of ["won", "lost", "cancelled", "refunded"] as const) expect(shownStatus(s, true)).toBe(s);
  });
});
