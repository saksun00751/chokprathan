/** The game providers as the back office's API describes them, and how they apply to this site. Pure. */
import { isIconName } from "./game-icon";

export interface ProviderInfo {
  id: string;
  name: string;
  group: string;
  sort: number;
  enabled: boolean;
  available: boolean;
  logo: string | null;
  icon: string | null;
}

export interface AdminApiConfig {
  url: string;
  key: string;
}

const MIN_KEY = 32;
const MAX_PROVIDERS = 1000;
const LOCAL = new Set(["localhost", "127.0.0.1"]);

/** The key must not travel in the clear, so plain http is for this machine only. */
export function adminApiConfig(url: string | undefined, key: string | undefined, path = "/api/v1/game-providers"): AdminApiConfig | "unset" | "invalid" {
  const base = url?.trim() ?? "";
  const secret = key?.trim() ?? "";
  if (!base || !secret) return "unset";
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    return "invalid";
  }
  const safe = parsed.protocol === "https:" || (parsed.protocol === "http:" && LOCAL.has(parsed.hostname));
  if (!safe || parsed.username || parsed.password || secret.length < MIN_KEY) return "invalid";
  return { url: new URL(path, parsed).toString(), key: secret };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function parseOne(v: unknown): ProviderInfo | null {
  if (!isRecord(v)) return null;
  const { id, name, group, sort, enabled, available, logo, icon } = v;
  if (typeof id !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(id)) return null;
  if (typeof name !== "string" || typeof group !== "string" || !Number.isInteger(sort)) return null;
  if (typeof enabled !== "boolean" || typeof available !== "boolean") return null;
  if (logo !== null && (typeof logo !== "string" || !/^[a-z0-9-]{1,40}\.(png|jpg|webp)$/.test(logo))) return null;
  // An older back office sends no icon, and a bad one costs only that picture, not the whole answer.
  return { id, name, group, sort: sort as number, enabled, available, logo, icon: isIconName(icon) ? icon : null };
}

/** null unless the whole answer is good: a broken or empty list must not empty the games page. */
export function parseProviders(body: unknown): ProviderInfo[] | null {
  const list = isRecord(body) ? body.providers : null;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_PROVIDERS) return null;
  const out = list.map(parseOne);
  return out.every((p): p is ProviderInfo => p !== null) ? out : null;
}

/** A product of this site's database that has games. */
export interface StockedProduct {
  product_id: string;
  name: string;
  grp: string;
  games: number;
  logo: string | null;
  icon: string | null;
  enabled: number;
  available: number;
}

/** Whether members may play a product: the API's word when there is one, else the database's. */
export function offered(productId: string, row: { enabled: number; available: number }, providers: ProviderInfo[] | null): boolean {
  if (!providers) return row.enabled === 1 && row.available === 1;
  const p = providers.find((x) => x.id === productId);
  return !!p && p.enabled && p.available;
}

export function lobbyProducts(rows: StockedProduct[], providers: ProviderInfo[] | null) {
  const shown = rows.filter((r) => offered(r.product_id, r, providers));
  if (!providers) return shown.map(({ product_id, name, grp, games, logo, icon }) => ({ product_id, name, grp, games, logo, icon }));
  const byId = new Map(providers.map((p) => [p.id, p]));
  return shown
    .map((r) => ({ row: r, p: byId.get(r.product_id)! }))
    .sort((a, b) => a.p.sort - b.p.sort || a.p.name.localeCompare(b.p.name))
    .map(({ row, p }) => ({ product_id: row.product_id, name: p.name, grp: p.group, games: row.games, logo: p.logo, icon: p.icon }));
}
