import { NextResponse } from "next/server";
import { isAddress, type Address } from "viem";
import { getMontraToken } from "@/lib/montra/api";
import { getKv } from "@/lib/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * GET /api/montra/prices?tokens=0x..,0x..
 * Market cap (in the quote asset, and USD) for a batch of tokens, for the feed
 * cards. Read from Montra's indexer and cached per token for a minute.
 * Best-effort: a token that can't be read is simply omitted.
 */
const PRICE_TTL = 60; // seconds
const cacheKey = (t: string) => `price:montra:${t.toLowerCase()}`;

interface Price {
  marketCap: number;
  marketCapUsd: number | null;
  quoteSymbol: string;
}

async function readPrice(token: Address): Promise<Price | null> {
  const card = await getMontraToken(token);
  const marketCap = Number(card.marketCap);
  if (!Number.isFinite(marketCap)) return null;
  return { marketCap, marketCapUsd: card.marketCapUsd ?? null, quoteSymbol: card.quote.symbol };
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const tokens = (searchParams.get("tokens") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter((t): t is Address => isAddress(t))
    .slice(0, 24);

  if (tokens.length === 0) return NextResponse.json({ prices: {} });

  const kv = getKv();
  const prices: Record<string, Price> = {};
  const misses: Address[] = [];

  if (kv) {
    await Promise.all(
      tokens.map(async (t) => {
        try {
          const hit = await kv.get<Price>(cacheKey(t));
          if (hit) prices[t.toLowerCase()] = hit;
          else misses.push(t);
        } catch {
          misses.push(t);
        }
      }),
    );
  } else {
    misses.push(...tokens);
  }

  await Promise.all(
    misses.map(async (t) => {
      const p = await readPrice(t).catch(() => null);
      if (!p) return;
      prices[t.toLowerCase()] = p;
      if (kv) {
        try {
          await kv.set(cacheKey(t), p, { ex: PRICE_TTL });
        } catch {
          // ignore
        }
      }
    }),
  );

  return NextResponse.json({ prices });
}
