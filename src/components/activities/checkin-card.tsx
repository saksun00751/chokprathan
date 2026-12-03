"use client";

import { ArrowRight, CalendarCheck, Check } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { formatBaht } from "@/core/rules/money";
import { checkinMissing } from "@/domain/activities";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { checkInAction } from "@/server/actions/activities";
import type { CheckinState } from "@/server/services/checkin";

/** Claim today's check-in and say how it went. */
function useCheckIn() {
  const toast = useToast();
  const [pending, start] = useTransition();
  const claim = () =>
    start(async () => {
      const r = await checkInAction();
      if (r.ok) {
        if (r.message) toast.success(r.message);
      } else toast.error(r.error);
    });
  return { pending, claim };
}

/** The 7-day streak and today's check-in button. */
export function CheckinCard({
  rewards,
  requireDeposit,
  withinDays,
  minDeposit,
  me,
}: {
  rewards: number[];
  requireDeposit: boolean;
  withinDays: number;
  minDeposit: number;
  /** null when signed out */
  me: CheckinState | null;
}) {
  const { t } = useI18n();
  const c = t.site.activities.checkin;
  const { pending, claim } = useCheckIn();
  const day = me?.day ?? 1;
  const claimedUpTo = me ? (me.claimed ? day : day - 1) : 0;
  const missing = me ? checkinMissing({ requireDeposit, minDeposit }, me.deposited) : 0;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-2">{requireDeposit ? fmt(c.rule, { amount: formatBaht(minDeposit, { decimals: "auto" }), days: withinDays }) : c.ruleOpen}</p>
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

/** One line for the home page: today's day of the streak, and the button or what is still missing. */
export function CheckinStrip({ rewards, requireDeposit, minDeposit, me }: { rewards: number[]; requireDeposit: boolean; minDeposit: number; me: CheckinState }) {
  const { t } = useI18n();
  const c = t.site.activities.checkin;
  const { pending, claim } = useCheckIn();
  const missing = checkinMissing({ requireDeposit, minDeposit }, me.deposited);

  return (
    <section aria-label={c.title} className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-3.5 shadow-card">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-soft text-brand" aria-hidden="true">
        <CalendarCheck className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <Link href="/activities" className="inline-flex items-center gap-1 text-sm font-semibold hover:text-brand">
          {c.title} <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
        <p className="text-xs text-ink-3">
          {fmt(c.day, { n: me.day })} · <span className="tnum">{fmt(c.reward, { n: rewards[me.day - 1].toLocaleString("en-US") })}</span>
          {!me.claimed && missing > 0 && ` · ${fmt(c.need, { amount: formatBaht(missing, { decimals: "auto" }) })}`}
        </p>
      </div>
      {me.claimed ? (
        <p className="flex items-center gap-1 text-sm font-medium text-success">
          <Check className="size-4" aria-hidden="true" />
          {c.claimed}
        </p>
      ) : missing > 0 ? (
        <ButtonLink href="/wallet/deposit" variant="secondary">
          {t.site.account.deposit}
        </ButtonLink>
      ) : (
        <Button loading={pending} onClick={claim}>
          {fmt(c.button, { n: rewards[me.day - 1] })}
        </Button>
      )}
    </section>
  );
}
