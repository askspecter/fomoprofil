import { MONTRA_API } from "./registry";

/**
 * Typed helpers for Montra's public indexer API (https://montramarkets.xyz/docs/api).
 * Read-only, no key, open to any origin. Amounts are integer strings in base
 * units; prices and market caps are decimal strings in the quote asset.
 */

export interface MontraQuote {
  address: string;
  symbol: string;
  decimals: number;
  native: boolean;
  usd: number | null;
}

export interface MontraTokenCard {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  creator: string;
  poolId: `0x${string}`;
  quote: MontraQuote;
  supply: string;
  burned: string;
  price: string;
  priceUsd: number | null;
  marketCap: string;
  marketCapUsd: number | null;
  volume24h: string;
  volume24hUsd: number | null;
  change24hPct: number | null;
  holders: number;
  swaps: number;
  launchedAt: number;
  totalFeePips: number;
  recipient: string;
  recipientKind: "holders" | "creator" | "splitter" | "wallet";
  graduation: { stage: "new" | "graduating" | "graduated"; progressBps: number; graduatedAt: number | null };
  lpLine?: { progressBps: number; active: boolean };
}

export interface MontraTokenDetail extends MontraTokenCard {
  description?: string;
  metadata?: { website?: string; twitter?: string; telegram?: string; discord?: string } | null;
  pool?: { hook: string; quoteIsCurrency0: boolean; earlyBuyFeeUntil?: number | null } | null;
}

export interface MontraCandle {
  t: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volumeQuote: string;
  trades: number;
  quoteUsd: number | null;
}

export interface MontraConfig {
  chainId: number;
  launchFee: string;
  launchEnabled: boolean;
  contracts: Record<string, string | string[] | null>;
  quotes: (MontraQuote & { enabled: boolean })[];
}

export class MontraApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function getJson<T>(path: string, timeoutMs = 8000): Promise<T> {
  const res = await fetch(`${MONTRA_API}${path}`, {
    cache: "no-store",
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      /* ignore */
    }
    throw new MontraApiError(msg || `Montra API ${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

export function getMontraConfig(): Promise<MontraConfig> {
  return getJson<MontraConfig>("/api/config");
}

export function getMontraToken(token: string): Promise<MontraTokenDetail> {
  return getJson<MontraTokenDetail>(`/api/tokens/${token.toLowerCase()}`);
}

export async function getMontraCandles(token: string, interval = "15m", limit = 500): Promise<MontraCandle[]> {
  const d = await getJson<{ candles: MontraCandle[] }>(
    `/api/tokens/${token.toLowerCase()}/candles?interval=${interval}&limit=${limit}`,
  );
  return d.candles ?? [];
}

export async function searchMontraTokens(search: string, limit = 10): Promise<MontraTokenCard[]> {
  const d = await getJson<{ tokens: MontraTokenCard[] }>(
    `/api/tokens?search=${encodeURIComponent(search)}&limit=${limit}`,
  );
  return d.tokens ?? [];
}

/** Supply still in existence, in whole tokens (18 decimals). */
export function circulatingSupply(card: Pick<MontraTokenCard, "supply" | "burned">): number {
  try {
    return Number(BigInt(card.supply) - BigInt(card.burned || "0")) / 1e18;
  } catch {
    return Number(card.supply) / 1e18;
  }
}
