"use client";

import { ChevronRight, Dices, Gamepad2, Search, Trophy, Volleyball } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { byPopularity, lobbySections, searchProviders } from "@/domain/game-lobby";
import type { GameGroup } from "@/domain/game-products";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import type { LobbyProduct } from "@/server/data/games";

const ICON: Record<GameGroup, typeof Gamepad2> = { slot: Gamepad2, casino: Dices, sport: Volleyball, other: Trophy };
const HUE: Record<GameGroup, number> = { slot: 282, casino: 22, sport: 150, other: 250 };

/** The lobby's providers, icon over name: sections by group on the "all" view, one grid for a group or a search. */
export function ProviderGrid({ products, group }: { products: LobbyProduct[]; group: GameGroup | null }) {
  const { t } = useI18n();
  const g = t.site.games;
  const [query, setQuery] = useState("");
  const found = searchProviders(products, query);
  const sections = group === null && !query.trim();

  return (
    <div className="flex flex-col gap-5">
      <label className="relative block max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
        <span className="sr-only">{g.searchProvider}</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={g.searchProvider}
          className="h-11 w-full rounded-control border border-line-strong bg-surface pr-3 pl-9"
        />
      </label>
      {found.length === 0 ? (
        <p className="rounded-card border border-line bg-surface px-4 py-10 text-center text-ink-3">{g.noProviders}</p>
      ) : sections ? (
        lobbySections(found).map((s) => (
          <section key={s.group} aria-labelledby={`providers-${s.group}`}>
            <div className="mb-3 flex items-baseline gap-2">
              <h2 id={`providers-${s.group}`} className="text-lg font-semibold">
                {g.categories[s.group]}
              </h2>
              <span className="text-sm text-ink-3">{fmt(g.providersCount, { n: s.total })}</span>
              {s.more && (
                <Link href={`/games?group=${s.group}`} className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">
                  {g.viewAll}
                  <span className="sr-only"> {g.categories[s.group]}</span>
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Link>
              )}
            </div>
            <Tiles items={s.items} />
          </section>
        ))
      ) : (
        <Tiles items={byPopularity(found)} />
      )}
    </div>
  );
}

function Tiles({ items }: { items: LobbyProduct[] }) {
  const g = useI18n().t.site.games;
  return (
    // Four across on phones, six on wider screens: a section's twelve providers fill whole rows in both.
    <ul className="grid grid-cols-4 gap-x-2 gap-y-4 md:grid-cols-6 md:gap-x-3">
      {items.map((p) => {
        const Icon = ICON[p.group];
        return (
          <li key={p.id} className="min-w-0">
            <Link href={`/games?group=${p.group}&product=${encodeURIComponent(p.id)}`} className="group flex flex-col items-center gap-1.5 text-center">
              <span
                className="flex aspect-square w-full max-w-36 items-center justify-center overflow-hidden rounded-[22%] text-white shadow-card transition-transform group-hover:-translate-y-1"
                style={{ background: `linear-gradient(140deg, oklch(0.38 0.13 ${HUE[p.group]}), oklch(0.26 0.1 ${HUE[p.group] + 20}))` }}
              >
                <Picture icon={p.icon} logo={p.logo} Fallback={Icon} />
              </span>
              <span className="line-clamp-3 text-[13px] leading-tight font-bold break-words md:text-[15px]">{p.name}</span>
              <span className="sr-only">{fmt(g.gamesCount, { n: p.games })}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The provider's icon (it fills the square), else its logo, else the group's symbol. A picture that
 * fails to load (some icons come from the back office) steps down to the next. Uploaded there; the
 * name below the picture already says which provider it is.
 */
function Picture({ icon, logo, Fallback }: { icon: string | null; logo: string | null; Fallback: typeof Gamepad2 }) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const name = [icon, logo].find((n): n is string => !!n && !failed.has(n));
  if (!name) return <Fallback className="size-2/5 text-white/70" aria-hidden="true" />;
  const drop = () => setFailed((prev) => (prev.has(name) ? prev : new Set(prev).add(name)));
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={name}
      src={`/media/${name}`}
      alt=""
      loading="lazy"
      onError={drop}
      // It may have failed before this component came alive, with no event left to hear.
      ref={(el) => {
        if (el?.complete && el.naturalWidth === 0) drop();
      }}
      className={`size-full min-h-0 ${name === icon ? "object-cover" : "object-contain p-2"}`}
    />
  );
}
