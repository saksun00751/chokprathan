import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Suspense } from "react";
import { PageHeader, Skeleton, TabLinks } from "@/components/ui/primitives";
import { GAME_GROUPS } from "@/domain/game-products";
import { fmt } from "@/i18n/format";
import { getI18n, pageMeta } from "@/i18n/rsc";
import { getGameLobby } from "@/server/data/games";
import { getGames, type GameCategory } from "@/server/data/member";
import { GameGrid } from "./game-grid";
import { PlayGrid } from "./play-grid";
import { ProviderGrid } from "./provider-grid";

export const generateMetadata = () => pageMeta("games");

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function GamesPage({ searchParams }: PageProps<"/[lang]/games">) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t.meta.games.title} description={t.site.games.description} />
      <Suspense fallback={<Skeleton className="h-96 rounded-card" />}>
        <GamesBody searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function GamesBody({ searchParams }: Pick<PageProps<"/[lang]/games">, "searchParams">) {
  const sp = await searchParams;
  const [lobby, { t }] = await Promise.all([getGameLobby({ group: one(sp.group), product: one(sp.product) }), getI18n()]);
  const g = t.site.games;
  if (!lobby.ready) return <Placeholder category={one(sp.category)} />;

  const tabs = [
    { href: "/games", label: t.common.all, active: lobby.group === null && !lobby.selected },
    ...GAME_GROUPS.filter((k) => lobby.counts[k] > 0).map((k) => ({
      href: `/games?group=${k}`,
      label: g.categories[k],
      active: lobby.group === k || lobby.selected?.group === k,
    })),
  ];

  if (lobby.selected) {
    const p = lobby.selected;
    return (
      <>
        <TabLinks label={g.tabsLabel} className="mb-5" items={tabs} />
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Link href={`/games?group=${p.group}`} className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">
            <ChevronLeft className="size-4" aria-hidden="true" />
            {g.allProviders}
          </Link>
          <h2 className="text-lg font-semibold">{p.name}</h2>
          <span className="text-sm text-ink-3">{fmt(g.gamesCount, { n: lobby.games.length })}</span>
        </div>
        <PlayGrid productId={p.id} games={lobby.games} signedIn={lobby.signedIn} />
      </>
    );
  }

  return (
    <>
      <TabLinks label={g.tabsLabel} className="mb-5" items={tabs} />
      {/* Keyed by group: a search typed on one tab does not follow to the next. */}
      <ProviderGrid key={lobby.group ?? "all"} products={lobby.products} group={lobby.group} />
    </>
  );
}

/** Until the game catalog has been synced from the aggregator, the page keeps its preview. */
async function Placeholder({ category }: { category?: string }) {
  const { t } = await getI18n();
  const TABS: (GameCategory | "all")[] = ["all", "casino", "slot", "sport"];
  const active = TABS.find((k) => k === category) ?? "all";
  const games = await getGames(active === "all" ? undefined : active);
  return (
    <>
      <TabLinks
        label={t.site.games.tabsLabel}
        className="mb-5"
        items={TABS.map((k) => ({
          href: k === "all" ? "/games" : `/games?category=${k}`,
          label: k === "all" ? t.common.all : t.site.games.categories[k],
          active: k === active,
        }))}
      />
      <GameGrid games={games} />
    </>
  );
}
