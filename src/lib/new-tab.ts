/**
 * A tab for an address that is only known after asking the server. A browser allows a new tab only
 * during the tap itself, so an empty one is opened then and sent on later. Where no tab may be opened
 * (some in-app browsers), the address is opened here instead.
 */
export function reserveTab(win: Pick<Window, "open" | "location">, waiting: string) {
  const tab = win.open("", "_blank");
  if (tab) {
    // The page that lands there must not reach back into this one.
    tab.opener = null;
    tab.document.title = waiting;
    tab.document.body.textContent = waiting;
  }
  return {
    /** False when the member closed the empty tab meanwhile: they no longer want it. */
    go(url: string) {
      if (!tab) win.location.assign(url);
      else if (tab.closed) return false;
      else tab.location.replace(url);
      return true;
    },
    cancel() {
      tab?.close();
    },
  };
}
