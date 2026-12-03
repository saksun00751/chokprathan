"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { formatBaht } from "@/core/rules/money";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { checkInAction } from "@/server/actions/activities";
import type { CheckinState } from "@/server/services/checkin";

/** The 7-day streak and today's check-in button. */
export function CheckinCard({
  rewards,
  withinDays,
  minDeposit,
  me,
}: {
  rewards: number[];
  withinDays: number;
  minDeposit: number;
  /** null when signed out */
  me: CheckinState | null;
}) {
  const { t } = useI18n();
  const c = t.site.activities.checkin;
  const toast = useToast();
  const [pending, start] = useTransition();
  const day = me?.day ?? 1;
  const claimedUpTo = me ? (me.claimed ? day : day - 1) : 0;
  const missing = me ? Math.max(0, minDeposit - me.deposited) : 0;

  const claim = () =>
    start(async () => {
      const r = await checkInAction();
      if (r.ok) {
        if (r.message) toast.success(r.message);
      } else toast.error(r.error);
    });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-2">{fmt(c.rule, { amount: formatBaht(minDeposit, { decimals: "auto" }), days: withinDays })}</p>
      <ol className="grid grid-cols-4 gap-2 sm:grid-cols-7">
        {rewards.map((points, i) => {
          const n = i + 1;
          const done = n <= claimedUpTo;
          const current = !!me && n === day;
          return (
            <li
              key={n}
              aria-current={current ? "date" : undefined}
              className={`flex flex-col items-center gap-0.5 rounded-control border px-1 py-2 text-center ${
                current ? "border-brand bg-brand-soft" : "border-line bg-panel"
              }`}
            >
              <span className="text-xs text-ink-3">{current ? c.today : fmt(c.day, { n })}</span>
              <span className="tnum text-lg font-semibold">+{points.toLocaleString("en-US")}</span>
              {done && (
                <span className="flex items-center gap-0.5 text-xs text-success">
                  <Check className="size-3.5" aria-hidden="true" />
                  {c.claimed}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {!me ? (
        <Link href="/login?next=/activities" className="font-semibold text-brand hover:underline">
          {c.signIn}
        </Link>
      ) : !me.ready ? (
        <p className="text-sm text-ink-3">{c.notReady}</p>
      ) : me.claimed ? (
        <p className="text-sm font-medium">{c.done}</p>
      ) : missing > 0 ? (
        <p className="text-sm">
          {fmt(c.need, { amount: formatBaht(missing, { decimals: "auto" }) })}{" "}
          <Link href="/wallet/deposit" className="font-semibold text-brand hover:underline">
            {t.site.activities.deposit}
          </Link>
        </p>
      ) : (
        <Button size="lg" loading={pending} onClick={claim}>
          {fmt(c.button, { n: rewards[day - 1] })}
        </Button>
      )}
    </div>
  );
}
