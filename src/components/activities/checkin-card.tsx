"use client";

import { ArrowRight, CalendarCheck, Check } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { formatBaht } from "@/core/rules/money";
import { checkinMissing } from "@/domain/activities";
import { Coin, CoinStack } from "@/components/art/pieces";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { cn } from "@/lib/cn";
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

/** One card for each day of the streak: claimed ones ticked, today's ringed, the last one spanning the short row on phones. */
function DayCards({ rewards, claimedUpTo, today }: { rewards: number[]; claimedUpTo: number; today: number | null }) {
  const { t } = useI18n();
  const c = t.site.activities.checkin;
  return (
    <ol className="grid grid-cols-4 gap-2 sm:grid-cols-7">
      {rewards.map((points, i) => {
        const n = i + 1;
        const done = n <= claimedUpTo;
        const current = n === today;
        const last = n === rewards.length;
        return (
          <li
            key={n}
            aria-current={current ? "date" : undefined}
            className={cn(
              "flex min-w-0 flex-col items-center gap-1 rounded-control border px-1 py-2.5 text-center",
              current ? "border-brand bg-brand-soft ring-1 ring-brand" : done ? "border-transparent bg-success-soft" : "border-line bg-panel",
              last && "col-span-2 sm:col-span-1",
            )}
          >
            <span className={cn("text-xs", current ? "font-semibold text-brand-soft-ink" : "text-ink-3")}>{current ? c.today : fmt(c.day, { n })}</span>
            <span className="grid h-9 place-items-center" aria-hidden="true">
              {done ? (
                <span className="grid size-8 place-items-center rounded-full bg-success text-white">
                  <Check className="size-5" />
                </span>
              ) : last ? (
                <CoinStack className="h-9" count={3} />
              ) : (
                <Coin className={cn("size-8", !current && "opacity-55")} />
              )}
            </span>
            <span className="tnum text-sm font-semibold">{fmt(c.reward, { n: points.toLocaleString("en-US") })}</span>
            {done && <span className="sr-only">{c.claimed}</span>}
          </li>
        );
      })}
    </ol>
  );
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
      <DayCards rewards={rewards} claimedUpTo={claimedUpTo} today={me ? day : null} />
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

/** The home page's check-in: the whole streak, and today's button or what is still missing. */
export function CheckinStrip({ rewards, requireDeposit, minDeposit, me }: { rewards: number[]; requireDeposit: boolean; minDeposit: number; me: CheckinState }) {
  const { t } = useI18n();
  const c = t.site.activities.checkin;
  const { pending, claim } = useCheckIn();
  const missing = checkinMissing({ requireDeposit, minDeposit }, me.deposited);

  return (
    <section aria-label={c.title} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <CalendarCheck className="size-5 text-brand" aria-hidden="true" />
          {c.title}
        </h2>
        <Link href="/activities" className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">
          {t.site.home.seeAll} <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      <DayCards rewards={rewards} claimedUpTo={me.claimed ? me.day : me.day - 1} today={me.day} />
      {me.claimed ? (
        <p className="text-sm font-medium text-success">{c.done}</p>
      ) : missing > 0 ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink-2">{fmt(c.need, { amount: formatBaht(missing, { decimals: "auto" }) })}</p>
          <ButtonLink href="/wallet/deposit" variant="secondary">
            {t.site.account.deposit}
          </ButtonLink>
        </div>
      ) : (
        <Button size="lg" loading={pending} onClick={claim} className="sm:self-center sm:px-10">
          {fmt(c.button, { n: rewards[me.day - 1] })}
        </Button>
      )}
    </section>
  );
}
