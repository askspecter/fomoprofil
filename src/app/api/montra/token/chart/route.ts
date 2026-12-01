import { NextResponse } from "next/server";
import { isAddress } from "viem";
import { circulatingSupply, getMontraCandles, getMontraToken } from "@/lib/montra/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * GET /api/montra/token/chart?address=0x...&interval=15m
 * Market-cap series for a token from Montra's indexer candles: each point is
 * the candle's close × circulating supply, in USD where the quote has a dollar
 * price (else in the quote asset).
 */
interface Point {
  t: number;
  mc: number;
  p: number | null;
}

const INTERVALS = new Set(["1m", "5m", "15m", "1h", "4h", "1d"]);

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const address = searchParams.get("address");
  if (!address || !isAddress(address)) {
    return NextResponse.json({ points: [] }, { status: 400 });
  }
  const interval = INTERVALS.has(searchParams.get("interval") ?? "") ? searchParams.get("interval")! : "15m";

  try {
    const [card, candles] = await Promise.all([getMontraToken(address), getMontraCandles(address, interval, 500)]);
    const supply = circulatingSupply(card);
    const points: Point[] = candles
      .map((c) => {
        const close = Number(c.close);
        const usd = c.quoteUsd ?? null;
        const p = usd != null ? close * usd : close;
        return { t: c.t, mc: p * supply, p };
      })
      .filter((pt) => Number.isFinite(pt.mc) && pt.mc > 0);
    return NextResponse.json({ points, usd: candles.some((c) => c.quoteUsd != null) });
  } catch {
    return NextResponse.json({ points: [] });
  }
}
