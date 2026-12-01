import { searchMontraTokens } from "../montra/api";

export interface AvailabilityResult {
  ticker: string;
  taken: boolean;
  matches: Array<{ name: string; symbol: string; address: string }>;
  note: string;
}

/**
 * Best-effort on-chain availability check for a ticker.
 *
 * Token symbols are NOT unique on an EVM chain - anyone can deploy "$DOGE".
 * So this is a collision *warning*, not a hard reservation: we query Montra's
 * token search on Elysium and report existing matches so the creator can pick
 * a less-crowded ticker.
 */
export async function checkTickerAvailability(ticker: string): Promise<AvailabilityResult> {
  const symbol = ticker.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const empty: AvailabilityResult = {
    ticker: symbol,
    taken: false,
    matches: [],
    note: "Token symbols aren't guaranteed unique on-chain. This is a collision warning, not a reservation.",
  };
  if (!symbol) return empty;

  try {
    const tokens = await searchMontraTokens(symbol, 20);
    const matches = tokens
      .filter((t) => String(t.symbol ?? "").toUpperCase() === symbol)
      .slice(0, 5)
      .map((t) => ({ name: t.name, symbol: t.symbol, address: t.address }));

    return { ...empty, taken: matches.length > 0, matches };
  } catch {
    // Montra's API unreachable → don't block the flow, just say we couldn't check.
    return { ...empty, note: "Couldn't reach Montra to check availability right now." };
  }
}
