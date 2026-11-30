import "server-only";

/**
 * What this site needs of the game aggregator (AMB SuperAPI, seamless wallet): checking and
 * answering its callbacks. The back office makes every call to its API and holds the API key.
 *   AMB_SIGNATURE_KEY  signatureKey from the AMB back office (verifies every callback)
 *   AMB_USER_PREFIX    prefix of members' game usernames (default "cp"; same as the back office)
 *   AMB_CURRENCY       default THB (same as the back office)
 *   AMB_CALLBACK_IPS   optional comma list: only these IPs may call the callbacks
 *   AMB_ALLOW_UNSIGNED "1" accepts unsigned callbacks, and only from AMB_CALLBACK_IPS
 */

const env = () => ({
  signatureKey: (process.env.AMB_SIGNATURE_KEY ?? "").trim(),
  prefix: ((process.env.AMB_USER_PREFIX ?? "cp").toLowerCase().replace(/[^a-z0-9]/g, "") || "cp").slice(0, 8),
  currency: (process.env.AMB_CURRENCY ?? "THB").trim().toUpperCase(),
  callbackIps: (process.env.AMB_CALLBACK_IPS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  allowUnsigned: process.env.AMB_ALLOW_UNSIGNED === "1",
});

export const ambSignatureKey = () => env().signatureKey;
export const ambPrefix = () => env().prefix;
export const ambCurrency = () => env().currency;
export const ambCallbackIps = () => env().callbackIps;
export const ambAllowUnsigned = () => env().allowUnsigned && env().callbackIps.length > 0;
