import "server-only";
import { adminApiConfig } from "@/domain/admin-providers";
import { isIconName } from "@/domain/game-icon";

/**
 * Provider icons are files on the back office; the site fetches them with the API key and keeps a
 * bounded copy in memory (names are never reused). Failures are not remembered.
 */

const TIMEOUT_MS = 3_000;
const MAX_ICON_BYTES = 2 * 1024 * 1024;
const HOT_LIMIT = 16 * 1024 * 1024;

interface Deps {
  config: (name: string) => { url: string; key: string } | null;
  fetch: typeof fetch;
  timeoutMs?: number;
}

export function createIconSource({ config, fetch, timeoutMs = TIMEOUT_MS }: Deps) {
  const hot = new Map<string, Buffer>();
  let hotBytes = 0;

  return async function icon(name: string): Promise<Buffer | null> {
    if (!isIconName(name)) return null;
    const cached = hot.get(name);
    if (cached) return cached;
    const c = config(name);
    if (!c) return null;
    try {
      // A redirect could carry the key somewhere else.
      const res = await fetch(c.url, { headers: { Authorization: `Bearer ${c.key}` }, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
      if (res.status !== 200 || res.headers.get("content-type") !== "image/webp") return null;
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length === 0 || bytes.length > MAX_ICON_BYTES) return null;
      if (!hot.has(name) && hotBytes + bytes.length <= HOT_LIMIT) {
        hot.set(name, bytes);
        hotBytes += bytes.length;
      }
      return bytes;
    } catch (error) {
      console.warn(`[admin-api] game icon unavailable (${error instanceof Error ? error.name : "error"})`);
      return null;
    }
  };
}

function envConfig(name: string) {
  const c = adminApiConfig(process.env.ADMIN_API_URL, process.env.ADMIN_API_KEY, `/api/v1/game-icons/${name}`);
  return typeof c === "string" ? null : c;
}

const store = globalThis as unknown as { __chokprathanIcons?: ReturnType<typeof createIconSource> };
export const adminIcon = (store.__chokprathanIcons ??= createIconSource({ config: envConfig, fetch: (input, init) => fetch(input, init) }));
