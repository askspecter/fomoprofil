import type { Address } from "viem";

/**
 * ─────────────────────────────────────────────────────────────────────────
 *  Montra address book (Elysium, chain 99901)
 * ─────────────────────────────────────────────────────────────────────────
 *  Montra builds its interface from ONE address, the LaunchpadRegistry, and
 *  reads every other address from it by name (get(bytes32)). The values below
 *  were read live from the registry and match api.montramarkets.xyz/api/config.
 *  They are the fallback; server reads refresh the replaceable ones (router,
 *  lens) from the registry at runtime — see montraAddresses() in client.ts.
 *
 *  Source: https://montramarkets.xyz/docs/contracts
 * ─────────────────────────────────────────────────────────────────────────
 */
export const MONTRA = {
  registry: ((process.env.NEXT_PUBLIC_MONTRA_REGISTRY as Address) ||
    "0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7") as Address,
  /** LaunchFactory proxy: launch(), configs, launchFee. Never moves. */
  factory: "0x38D3ef3A06D18fA3286Fb5dEAfe611be725fcD15" as Address,
  /** LaunchRouter: quoteExactIn / swapExactIn on one pool. */
  router: "0xc6E9a8E1a99023B67067B8A3605403b8d7B3A157" as Address,
  /** LaunchLens: read views (tokenView, poolView, creatorClaimable…). */
  lens: "0xb4c202910C40C3A83F6C55683460790AaEc487d4" as Address,
  quoteRegistry: "0x91756E3174d58482FbE59E1162573A69519c60Eb" as Address,
  /** Uniswap v4 PoolManager, where every Montra pool lives. */
  poolManager: "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1" as Address,
} as const;

/** Montra's public, read-only indexer API (no key; open to any origin). */
export const MONTRA_API = (process.env.NEXT_PUBLIC_MONTRA_API_URL || "https://api.montramarkets.xyz").replace(/\/$/, "");

/** Montra's site, for links. */
export const MONTRA_SITE = "https://montramarkets.xyz";

/** Fees are in pips: 1,000,000 = 100%. */
export const PIPS = 1_000_000;

/** pips → "2%" style label. */
export function pipsLabel(pips: number): string {
  const pct = (pips / PIPS) * 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2)}%`;
}

/** Anti-snipe window seconds → short label ("30s", "5m"). */
export function windowLabel(seconds: number): string {
  if (!seconds) return "Off";
  if (seconds < 60) return `${seconds}s`;
  return `${Math.round(seconds / 60)}m`;
}
