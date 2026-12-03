"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CopyButton } from "@/components/ui/action-button";
import { Button, buttonClass } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { chromeIntentUrl, inAppBrowser, lineExternalUrl, plainUrl } from "@/domain/in-app-browser";
import { useI18n } from "@/i18n/client";

const SKIPPED = "open-in-browser:skipped";
const TRIED = "open-in-browser:tried";

// Some web views refuse storage: the advice then simply shows again on the next page load.
const read = (key: string) => {
  try {
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};
const write = (key: string) => {
  try {
    sessionStorage.setItem(key, "1");
  } catch {}
};
const never = () => () => {};

/**
 * On a phone, inside another app's browser: leave for Chrome or Safari by itself where the app
 * allows it (LINE; Chrome on Android), and say how otherwise. Members may always stay.
 */
export function OpenInBrowser() {
  // The server knows neither, so nothing is rendered until the page is alive.
  const userAgent = useSyncExternalStore(never, () => navigator.userAgent, () => "");
  const skipped = useSyncExternalStore(never, () => read(SKIPPED), () => true);
  const [closed, setClosed] = useState(false);
  const app = inAppBrowser(userAgent);
  const active = !!app && !skipped && !closed;

  useEffect(() => {
    const found = inAppBrowser(userAgent);
    if (!found || read(SKIPPED) || read(TRIED)) return;
    const out = found.line ? lineExternalUrl(location.href) : found.os === "android" ? chromeIntentUrl(location.href) : null;
    if (!out) return;
    write(TRIED);
    location.replace(out);
  }, [userAgent]);

  if (!active) return null;
  return (
    <Advice
      android={app.os === "android"}
      line={app.line}
      onStay={() => {
        write(SKIPPED);
        setClosed(true);
      }}
    />
  );
}

function Advice({ android, line, onStay }: { android: boolean; line: boolean; onStay: () => void }) {
  const o = useI18n().t.site.openBrowser;
  const href = location.href;
  const direct = line ? lineExternalUrl(href) : android ? chromeIntentUrl(href) : null;
  return (
    <Sheet
      open
      onClose={onStay}
      title={o.title}
      description={o.why}
      footer={
        <div className="flex flex-col gap-2">
          {direct && (
            <a href={direct} className={buttonClass("primary", "lg")}>
              {line ? o.openBrowser : o.openChrome}
            </a>
          )}
          <CopyButton text={plainUrl(href)} label={o.copyLink} className="h-11 w-full justify-center" />
          <Button variant="ghost" onClick={onStay}>
            {o.stay}
          </Button>
        </div>
      }
    >
      <ol className="list-decimal space-y-2 pl-5">
        <li>{o.stepMenu}</li>
        <li>{o.stepChoose}</li>
        <li>{o.stepCopy}</li>
      </ol>
    </Sheet>
  );
}
