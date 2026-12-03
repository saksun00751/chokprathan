"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { formatBaht } from "@/core/rules/money";
import { Button, ButtonLink } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useI18n } from "@/i18n/client";
import { fmt, formatDateTime } from "@/i18n/format";
import { answered } from "@/lib/action";
import { redeemAction } from "@/server/actions/activities";
import type { ShopView } from "@/server/data/activities";

type Item = ShopView["items"][number];

/** An id for one confirmation, so sending it again cannot take the points twice. Works over plain http too. */
const newRequestId = () => (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).padEnd(10, "0");

const baht = (satang: number) => formatBaht(satang, { decimals: "auto" });

/** Packages of credit bought with points, each saying why it cannot be redeemed when it cannot. */
export function PointShop({ shop }: { shop: ShopView }) {
  const { lang, t } = useI18n();
  const s = t.site.activities.shop;
  const toast = useToast();
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState<{ item: Item; requestId: string } | null>(null);
  const [lost, setLost] = useState(false);

  if (!shop.ready) return <p className="text-sm text-ink-3">{s.notReady}</p>;

  const close = () => {
    setAsking(null);
    setLost(false);
  };
  const confirm = () => {
    if (!asking) return;
    const { item, requestId } = asking;
    start(async () => {
      const r = await answered(redeemAction({ itemId: item.id, points: item.points, credit: item.credit, requestId }));
      // No answer: keep the sheet, so a second try carries the same id.
      if (!r) return setLost(true);
      if (r.ok) {
        if (r.message) toast.success(r.message);
      } else toast.error(r.error);
      close();
    });
  };

  const need = shop.items.find((i) => i.block?.code === "deposit")?.block;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-2">
        {s.rule}
        {shop.turnoverX > 0 && ` ${fmt(t.site.activities.turnover, { x: shop.turnoverX })}`}
      </p>
      {shop.left !== null && (
        <p className="flex justify-between gap-2 rounded-control bg-panel px-3 py-2 text-sm text-ink-2">
          <span>{fmt(s.left, { n: shop.left })}</span>
          <span>{s.reset}</span>
        </p>
      )}
      {need && "short" in need && (
        <p className="text-sm">
          {fmt(s.need, { amount: baht(need.short) })}{" "}
          <Link href="/wallet/deposit" className="font-semibold text-brand hover:underline">
            {t.site.activities.deposit}
          </Link>
        </p>
      )}
      {shop.items.length === 0 ? (
        <p className="rounded-control bg-panel px-3 py-3 text-sm text-ink-3">{s.empty}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {shop.items.map((item) => {
            const b = item.block;
            const note = !b
              ? shop.signedIn
                ? s.ready
                : ""
              : b.code === "points"
                ? fmt(s.short, { n: b.short.toLocaleString("en-US") })
                : b.code === "deposit"
                  ? ""
                  : s[b.code];
            const label = !b ? s.redeem : b.code === "points" ? s.noPoints : b.code === "stock" || b.code === "budget" ? s.soldOut : s.redeem;
            return (
              <li key={item.id} className="flex flex-col gap-2 rounded-card border border-line p-3.5">
                <p className="tnum text-2xl font-semibold">฿{baht(item.credit)}</p>
                <p className="text-sm font-semibold text-brand-soft-ink">{fmt(s.cost, { n: item.points.toLocaleString("en-US") })}</p>
                <p className="text-xs text-ink-3">{fmt(s.perPoint, { amount: formatBaht(Math.round(item.credit / item.points)) })}</p>
                <p className="min-h-5 flex-1 text-xs text-ink-3">{note}</p>
                {shop.signedIn ? (
                  <Button disabled={!!b} onClick={() => setAsking({ item, requestId: newRequestId() })}>
                    {label}
                  </Button>
                ) : (
                  <ButtonLink href="/login?next=/activities" variant="secondary">
                    {s.signIn}
                  </ButtonLink>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {shop.history.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold">{s.history}</h3>
          <ul className="divide-y divide-line text-sm">
            {shop.history.map((h) => (
              <li key={h.id} className="flex justify-between gap-3 py-2">
                <span className="text-ink-2">
                  {formatDateTime(h.createdAt, lang)} · {fmt(s.pts, { n: h.points.toLocaleString("en-US") })}
                </span>
                <span className="tnum font-semibold text-success">+฿{baht(h.credit)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Sheet
        open={!!asking}
        onClose={close}
        title={s.confirmTitle}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={close}>
              {t.common.cancel}
            </Button>
            <Button loading={pending} onClick={confirm}>
              {s.confirm}
            </Button>
          </div>
        }
      >
        {asking && (
          <div className="flex flex-col gap-3">
            <dl className="flex flex-col gap-1.5 rounded-control bg-panel p-3.5">
              {[
                [s.usePoints, fmt(s.pts, { n: asking.item.points.toLocaleString("en-US") })],
                [s.getCredit, `฿${formatBaht(asking.item.credit)}`],
                [s.turnoverNeed, `฿${formatBaht(asking.item.credit * shop.turnoverX)}`],
                [s.pointsLeft, fmt(s.pts, { n: Math.max(0, shop.points - asking.item.points).toLocaleString("en-US") })],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt>{k}</dt>
                  <dd className="tnum font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-ink-3">{s.final}</p>
            {lost && (
              <p role="alert" className="text-sm text-danger">
                {s.noAnswer}
              </p>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
