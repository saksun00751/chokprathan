import { after, connection } from "next/server";
import { SC } from "@/domain/seamless";
import { ambAllowUnsigned, ambCallbackIps, ambCurrency, ambSignatureKey } from "@/server/amb";
import { signatureOk } from "@/server/amb-signature";
import { writeCallbackLog, type Refusal } from "@/server/game-callback-log";
import { clientInfo } from "@/server/request";
import { handleCallback, isCallback } from "@/server/services/games";

/**
 * Seamless-wallet callbacks from the game aggregator: register `<site>/api/amb` as the callback URL
 * in the AMB back office; it calls /checkBalance, /placeBets, /settleBets, ... under it.
 *
 * Every request must carry a valid signature (sapi-signature over the raw body and sapi-timestamp,
 * keyed with AMB_SIGNATURE_KEY). Without that key nothing is accepted. AMB_CALLBACK_IPS limits the
 * callers further; AMB_ALLOW_UNSIGNED=1 accepts unsigned calls only from those IPs.
 * Each call and its answer is logged after the response is sent.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/amb/[action]">) {
  await connection();
  const started = Date.now();
  const { action } = await params;
  const raw = await request.text();
  const { ip } = await clientInfo();
  let body: unknown = null;
  try {
    body = raw.length <= 1_000_000 ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  let signed = false;
  const answer = (response: Record<string, unknown>, refused: Refusal | null) => {
    const entry = { action, body, status: Number(response.statusCode), refused, signed, ip, response, ms: Date.now() - started, at: started };
    after(() => writeCallbackLog(entry));
    return Response.json(response, { headers: { "Cache-Control": "no-store" } });
  };
  const refuse = (statusCode: number, why: Refusal) =>
    answer(
      {
        id: crypto.randomUUID(),
        statusCode,
        timestampMillis: Date.now(),
        productId: typeof b.productId === "string" ? b.productId : "",
        currency: ambCurrency(),
      },
      why,
    );

  if (!isCallback(action)) return refuse(SC.forbidden, "action");
  const key = ambSignatureKey();
  if (!key) return refuse(SC.forbidden, "noKey");
  const allowed = ambCallbackIps();
  if (allowed.length > 0 && (!ip || !allowed.includes(ip))) return refuse(SC.forbidden, "ip");
  signed = signatureOk(raw, request.headers.get("sapi-timestamp"), request.headers.get("sapi-signature"), key);
  if (!signed && !ambAllowUnsigned()) return refuse(SC.invalidSignature, "signature");
  if (body === null) return refuse(SC.forbidden, "body");

  return answer(await handleCallback(action, body), null);
}
