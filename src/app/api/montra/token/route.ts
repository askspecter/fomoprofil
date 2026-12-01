import { NextResponse } from "next/server";
import { erc20Abi, getAddress, isAddress, zeroAddress, type Address } from "viem";
import { launchLensAbi, launchTokenAbi } from "@/lib/montra/abis";
import { montraAddresses, montraClient } from "@/lib/montra/client";
import { circulatingSupply, getMontraToken, MontraApiError, type MontraTokenDetail } from "@/lib/montra/api";
import { displayImage } from "@/lib/montra/metadata";
import { getKv } from "@/lib/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/montra/token?address=0x...
 * Live state of a Montra token for its profile-coin page: metadata, price and
 * market cap (from Montra's indexer), plus the pool key and router address the
 * trade widget needs (read on-chain through LaunchLens.tokenView).
 *
 * Cached briefly in KV, with a durable last-known copy served when a live read
 * fails, so a busy RPC shows slightly stale data instead of an error card.
 */
const FRESH_TTL = 15; // seconds
const freshKey = (t: string) => `token:montra:fresh:${t.toLowerCase()}`;
const lastKey = (t: string) => `token:montra:last:${t.toLowerCase()}`;

function bpsToFraction(bps: number | null | undefined): number | null {
  return typeof bps === "number" ? Math.min(1, Math.max(0, bps / 10_000)) : null;
}

const STAGE_LABEL: Record<string, string> = {
  new: "New",
  graduating: "About to graduate",
  graduated: "Graduated",
};

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const address = searchParams.get("address");
  if (!address || !isAddress(address)) {
    return NextResponse.json({ error: "The `address` param is not a valid address." }, { status: 400 });
  }
  const token = getAddress(address) as Address;
  const kv = getKv();

  if (kv) {
    try {
      const cached = await kv.get<Record<string, unknown>>(freshKey(token));
      if (cached) return NextResponse.json({ ...cached, cached: true });
    } catch {
      // ignore cache read errors
    }
  }

  try {
    const client = montraClient();
    const { lens, router } = await montraAddresses();

    const [card, view, poolId, info] = await Promise.all([
      getMontraToken(token).catch((e) => {
        if (e instanceof MontraApiError && e.status === 404) return null;
        return null; // indexer hiccup: fall back to on-chain reads below
      }),
      client
        .readContract({ address: lens, abi: launchLensAbi, functionName: "tokenView", args: [token] })
        .catch(() => null),
      client.readContract({ address: token, abi: launchTokenAbi, functionName: "poolId" }).catch(() => null),
      client.readContract({ address: token, abi: launchTokenAbi, functionName: "getTokenInfo" }).catch(() => null),
    ]);

    // tokenView reverts for any address that isn't a Montra launch token.
    if (!view || !poolId) {
      return NextResponse.json({ error: "No Montra launch found for this token." }, { status: 404 });
    }

    const quoteIsCurrency0 = view.config.quoteIsCurrency0;
    const quote = (quoteIsCurrency0 ? view.key.currency0 : view.key.currency1) as Address;
    const isNative = quote === zeroAddress;

    // Name/symbol/logo: prefer the indexer, else read the token itself.
    let name = card?.name ?? "";
    let symbol = card?.symbol ?? "";
    if (!card) {
      const [n, s] = await Promise.all([
        client.readContract({ address: token, abi: erc20Abi, functionName: "name" }).catch(() => ""),
        client.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }).catch(() => ""),
      ]);
      name = n;
      symbol = s;
    }
    const [creator, logoOnchain, descriptionOnchain] = info ?? [zeroAddress, "", ""];

    const quoteSymbol = card?.quote.symbol ?? (isNative ? "HYPE" : "quote");
    const quoteDecimals = card?.quote.decimals ?? 18;

    // Price/market cap in the quote asset and in USD (indexer). Fallback: price
    // from the pool's sqrtPriceX96 so the page still shows a figure.
    let price: number | null = card ? Number(card.price) : null;
    if (price == null) {
      const p = (Number(view.sqrtPriceX96) / 2 ** 96) ** 2; // currency1 per currency0, raw units
      const raw = quoteIsCurrency0 ? (p > 0 ? 1 / p : 0) : p; // quote per token, raw
      price = raw * 10 ** (18 - quoteDecimals);
    }
    const supply = card ? circulatingSupply(card) : null;
    const marketCap = card ? Number(card.marketCap) : supply != null && price != null ? price * supply : null;

    const payload = {
      token,
      name,
      symbol,
      decimals: 18,
      logo: displayImage(card?.imageUrl ?? logoOnchain),
      description: (card as MontraTokenDetail | null)?.description ?? descriptionOnchain,
      creator: (card?.creator ?? creator) as string,
      feeRecipient: (card?.recipient ?? view.config.recipient) as string,
      feeRecipientKind: card?.recipientKind ?? null,
      quote: { address: quote, symbol: quoteSymbol, decimals: quoteDecimals, native: isNative, usd: card?.quote.usd ?? null },
      price,
      priceUsd: card?.priceUsd ?? null,
      marketCap,
      marketCapUsd: card?.marketCapUsd ?? null,
      volume24hUsd: card?.volume24hUsd ?? null,
      change24hPct: card?.change24hPct ?? null,
      holders: card?.holders ?? null,
      totalFeePips: card?.totalFeePips ?? Number(view.totalFee),
      buyFeePips: Number(view.buyFee),
      stage: card?.graduation.stage ?? (view.config.stage >= 2 ? "graduated" : "new"),
      stageLabel: STAGE_LABEL[card?.graduation.stage ?? ""] ?? (view.config.stage >= 2 ? "Graduated" : "New"),
      graduationProgress: bpsToFraction(card?.graduation.progressBps ?? Number(view.graduationProgressBps)),
      pool: {
        poolId,
        router,
        lens,
        quoteIsCurrency0,
        key: {
          currency0: view.key.currency0,
          currency1: view.key.currency1,
          fee: view.key.fee,
          tickSpacing: view.key.tickSpacing,
          hooks: view.key.hooks,
        },
      },
    };

    if (kv) {
      try {
        await kv.set(freshKey(token), payload, { ex: FRESH_TTL });
        await kv.set(lastKey(token), payload);
      } catch {
        // ignore cache write errors
      }
    }

    return NextResponse.json(payload);
  } catch (err) {
    if (kv) {
      try {
        const last = await kv.get<Record<string, unknown>>(lastKey(token));
        if (last) return NextResponse.json({ ...last, stale: true });
      } catch {
        // ignore
      }
    }
    const raw = err instanceof Error ? err.message : "";
    const message = /rate limit|429|timeout|fetch failed/i.test(raw)
      ? "Elysium is busy right now. Try again in a moment."
      : raw || "Failed to read the token from chain.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
