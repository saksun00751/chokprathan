import "server-only";
import { adminApiConfig, type AdminApiConfig } from "@/domain/admin-providers";

/**
 * Game URLs come from the back office, which holds the aggregator's API key
 * (ADMIN_API_URL, ADMIN_LAUNCH_KEY). One try only: a retry could open a second session.
 */

/** Longer than the back office waits for the aggregator. */
const TIMEOUT_MS = 20_000;

export interface LaunchInput {
  userId: number;
  productId: string;
  gameCode: string;
  mobile: boolean;
  language: string;
}
export type LaunchAnswer = { ok: true; url: string } | { ok: false; error: "off" | "notFound" | "blocked" | "failed" };

export function createLauncher({ config, fetch, timeoutMs = TIMEOUT_MS }: { config: () => AdminApiConfig | null; fetch: typeof globalThis.fetch; timeoutMs?: number }) {
  return async function launch(input: LaunchInput): Promise<LaunchAnswer> {
    const c = config();
    if (!c) return { ok: false, error: "off" };
    let reason: string;
    try {
      const res = await fetch(c.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${c.key}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(input),
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = (await res.json().catch(() => null)) as { url?: unknown; error?: unknown } | null;
      if (res.status === 200 && typeof body?.url === "string" && body.url.startsWith("https://")) return { ok: true, url: body.url };
      if (res.status === 409 && (body?.error === "notFound" || body?.error === "blocked")) return { ok: false, error: body.error };
      reason = `HTTP ${res.status}`;
    } catch (error) {
      reason = error instanceof Error ? error.name : "error";
    }
    console.warn(`[admin-launch] no game URL (${reason}) for ${input.productId}`);
    return { ok: false, error: "failed" };
  };
}

function envConfig(): AdminApiConfig | null {
  const c = adminApiConfig(process.env.ADMIN_API_URL, process.env.ADMIN_LAUNCH_KEY, "/api/v1/game-launch");
  return typeof c === "string" ? null : c;
}
export const launchReady = () => envConfig() !== null;
export const requestLaunch = createLauncher({ config: envConfig, fetch: (input, init) => fetch(input, init) });
