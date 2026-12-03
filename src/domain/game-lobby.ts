/** How the games lobby orders, groups and searches providers. Pure. */
import { GAME_GROUPS, type GameGroup } from "./game-products";

export interface Provider {
  id: string;
  name: string;
  group: GameGroup;
  games: number;
}

/** Providers each section of the "all" view shows before its "view all" link. */
export const SECTION_SIZE = 12;

/** Most games first. The sort is stable: ties keep the order the back office gave. */
export const byPopularity = <P extends Provider>(list: readonly P[]): P[] => [...list].sort((a, b) => b.games - a.games);

export function lobbySections<P extends Provider>(list: readonly P[], size = SECTION_SIZE) {
  const sorted = byPopularity(list);
  return GAME_GROUPS.flatMap((group) => {
    const all = sorted.filter((p) => p.group === group);
    return all.length ? [{ group, total: all.length, items: all.slice(0, size), more: all.length > size }] : [];
  });
}

export function searchProviders<P extends Provider>(list: readonly P[], query: string): P[] {
  const q = query.trim().toLowerCase();
  return q ? list.filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)) : [...list];
}
