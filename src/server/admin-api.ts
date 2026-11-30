import "server-only";
import { adminApiConfig, parseProviders, type AdminApiConfig, type ProviderInfo } from "@/domain/admin-providers";

/**
 * The game providers from the back office's API (ADMIN_API_URL, ADMIN_API_KEY). The site must stay
 * playable without it: a failed call falls back to the last good answer, and with none to null,
 * which means "read the database".
 */

const FRESH_MS = 30_000;
const COOLDOWN_MS = 10_000;
const TIMEOUT_MS = 3_000;

interface Deps {
  config: () => AdminApiConfig | null;
  fetch: typeof fetch;
  now: () => number;
  timeoutMs?: number;
}

export function createProviderSource({ config, fetch, now, timeoutMs = TIMEOUT_MS }: Deps) {
  let last: ProviderInfo[] | null = null;
  let okAt = -Infinity;
  let failedAt = -Infinity;
  let inflight: Promise<ProviderInfo[] | null> | null = null;

  async function load(c: AdminApiConfig) {
    let reason = "";
    try {
      const res = await fetch(c.url, {
        headers: { Authorization: `Bearer ${c.key}`, Accept: "application/json" },
        // A redirect could carry the key somewhere else.
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const list = res.status === 200 ? parseProviders(await res.json()) : null;
      if (list) {
        last = list;
        okAt = now();
        failedAt = -Infinity;
        return list;
      }
      reason = res.status === 200 ? "unusable answer" : `HTTP ${res.status}`;
    } catch (error) {
      reason = error instanceof Error ? error.name : "error";
    }
    failedAt = now();
    console.warn(`[admin-api] game providers unavailable (${reason}); using ${last ? "the last answer" : "the database"}`);
    return last;
  }

  /** `fresh` skips the 30 s reuse (not the pause after a failure). */
  return async function providers({ fresh = false }: { fresh?: boolean } = {}): Promise<ProviderInfo[] | null> {
    const c = config();
    if (!c) return null;
    const at = now();
    if (!fresh && last && at - okAt < FRESH_MS) return last;
    if (at - failedAt < COOLDOWN_MS) return last;
    inflight ??= load(c).finally(() => {
      inflight = null;
    });
    return inflight;
  };
}

let warned = false;
function envConfig(): AdminApiConfig | null {
  const c = adminApiConfig(process.env.ADMIN_API_URL, process.env.ADMIN_API_KEY);
  if (c === "invalid" && !warned) {
    warned = true;
    console.warn("[admin-api] ADMIN_API_URL or ADMIN_API_KEY is not usable (https, or http on localhost; key of 32+ characters): reading the database");
  }
  return typeof c === "string" ? null : c;
}

const store = globalThis as unknown as { __chokprathanProviders?: ReturnType<typeof createProviderSource> };
export const adminProviders = (store.__chokprathanProviders ??= createProviderSource({
  config: envConfig,
  fetch: (input, init) => fetch(input, init),
  now: () => Date.now(),
}));
