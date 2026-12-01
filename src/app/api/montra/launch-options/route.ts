import { NextResponse } from "next/server";
import { getAddress, zeroAddress, type Address } from "viem";
import { launchFactoryAbi } from "@/lib/montra/abis";
import { montraAddresses, montraClient } from "@/lib/montra/client";
import { getMontraConfig } from "@/lib/montra/api";
import type { LaunchRow } from "@/lib/montra/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/montra/launch-options
 * Everything the create form needs, read live: the launch fee, whether launches
 * are open, the quote assets Montra has enabled, and every ENABLED factory row
 * (a fee tier + anti-snipe setting for one quote). Rows are switched on and off
 * over time, so they are read rather than hard-coded — but there are hundreds,
 * so the assembled answer is cached in-process for a few minutes.
 */
interface Options {
  launchFee: string;
  launchEnabled: boolean;
  quoteAssets: { asset: Address; symbol: string; name: string; decimals: number; usd: number | null }[];
  rows: LaunchRow[];
}

let cache: { at: number; value: Options } | null = null;
const TTL = 5 * 60_000;

async function readRows(): Promise<{ rows: LaunchRow[]; launchFee: bigint; launchEnabled: boolean }> {
  const client = montraClient();
  const { factory } = await montraAddresses();
  const [count, launchFee, launchEnabled] = await Promise.all([
    client.readContract({ address: factory, abi: launchFactoryAbi, functionName: "configCount" }),
    client.readContract({ address: factory, abi: launchFactoryAbi, functionName: "launchFee" }),
    client.readContract({ address: factory, abi: launchFactoryAbi, functionName: "launchEnabled" }),
  ]);

  const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i));
  const results = await client.multicall({
    contracts: ids.map((id) => ({
      address: factory,
      abi: launchFactoryAbi,
      functionName: "getConfig" as const,
      args: [id] as const,
    })),
    batchSize: 4096,
    allowFailure: true,
  });

  const rows: LaunchRow[] = [];
  results.forEach((r, i) => {
    if (r.status !== "success") return;
    const c = r.result;
    if (!c.enabled || !c.exists) return;
    rows.push({
      id: i,
      quote: getAddress(c.quote),
      totalFeePips: Number(c.totalFeePips),
      earlyBuyFeeStartPips: Number(c.earlyBuyFeeStartPips),
      earlyBuyFeeWindow: Number(c.earlyBuyFeeWindow),
    });
  });
  return { rows, launchFee, launchEnabled };
}

export async function GET() {
  if (cache && Date.now() - cache.at < TTL) return NextResponse.json({ ...cache.value, cached: true });

  try {
    const [{ rows, launchFee, launchEnabled }, config] = await Promise.all([
      readRows(),
      getMontraConfig().catch(() => null),
    ]);

    // Quote assets: those with at least one enabled row, named from Montra's API.
    const named = new Map(
      (config?.quotes ?? []).map((q) => [q.address.toLowerCase(), q] as const),
    );
    const seen = new Set<string>();
    const quoteAssets: Options["quoteAssets"] = [];
    for (const r of rows) {
      const key = r.quote.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const q = named.get(key);
      if (r.quote === zeroAddress) {
        quoteAssets.unshift({ asset: zeroAddress, symbol: "HYPE", name: "Hyperliquid", decimals: 18, usd: q?.usd ?? null });
      } else if (q && q.enabled !== false) {
        quoteAssets.push({ asset: r.quote, symbol: q.symbol, name: q.symbol, decimals: q.decimals, usd: q.usd ?? null });
      }
    }

    const value: Options = {
      launchFee: launchFee.toString(),
      launchEnabled,
      quoteAssets,
      rows: rows.filter((r) => seen.has(r.quote.toLowerCase()) && quoteAssets.some((q) => q.asset === r.quote)),
    };
    cache = { at: Date.now(), value };
    return NextResponse.json(value);
  } catch (err) {
    if (cache) return NextResponse.json({ ...cache.value, stale: true });
    const raw = err instanceof Error ? err.message : "";
    return NextResponse.json(
      {
        error: /rate limit|429|timeout|fetch failed/i.test(raw)
          ? "Elysium is busy right now. Try again in a moment."
          : "Couldn't read Montra's launch options.",
        launchFee: "0",
        launchEnabled: false,
        quoteAssets: [{ asset: zeroAddress, symbol: "HYPE", name: "Hyperliquid", decimals: 18, usd: null }],
        rows: [],
      },
      { status: 502 },
    );
  }
}
