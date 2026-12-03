import { describe, expect, test, vi } from "vitest";
import { reserveTab } from "./new-tab";

const setup = (blocked = false) => {
  const tab = { opener: {} as unknown, closed: false, document: { title: "", body: { textContent: "" } }, location: { replace: vi.fn() }, close: vi.fn() };
  const win = { open: vi.fn(() => (blocked ? null : tab)), location: { assign: vi.fn() } };
  return { tab, win, reserved: reserveTab(win as unknown as Window, "wait") };
};

describe("reserveTab", () => {
  test("opens an empty tab at once, cut off from this page, then sends it on", () => {
    const { tab, win, reserved } = setup();
    expect(win.open).toHaveBeenCalledWith("", "_blank");
    expect([tab.opener, tab.document.body.textContent]).toEqual([null, "wait"]);
    expect(reserved.go("https://game.test/x")).toBe(true);
    expect(tab.location.replace).toHaveBeenCalledWith("https://game.test/x");
    expect(win.location.assign).not.toHaveBeenCalled();
  });
  test("closes the tab when there is nowhere to go", () => {
    const { tab, reserved } = setup();
    reserved.cancel();
    expect(tab.close).toHaveBeenCalled();
  });
  test("leaves a tab the member closed alone", () => {
    const { tab, win, reserved } = setup();
    tab.closed = true;
    expect(reserved.go("https://game.test/x")).toBe(false);
    expect([tab.location.replace.mock.calls.length, win.location.assign.mock.calls.length]).toEqual([0, 0]);
  });
  test("opens here when no tab is allowed", () => {
    const { win, reserved } = setup(true);
    reserved.go("https://game.test/x");
    reserved.cancel();
    expect(win.location.assign).toHaveBeenCalledWith("https://game.test/x");
  });
});
