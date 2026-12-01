import { NextResponse } from "next/server";
import { getAddress, isAddress, type Address } from "viem";
import { launchLensAbi } from "@/lib/montra/abis";
import { montraAddresses, montraClient } from "@/lib/montra/client";
import { MONTRA_API } from "@/lib/montra/registry";
import type { MontraTokenCard } from "@/lib/montra/api";
import { displayImage } from "@/lib/montra/metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/montra/fees?wallet=0x...
 * Every Montra pool whose creator fees pay this wallet directly (Montra's
 * /api/wallets/{wallet}/lanes), with what claim() would pay right now, read
 * on-chain through LaunchLens (hook from tokenView, then creatorClaimable).
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const wallet = searchParams.get("wallet");
  if (!wallet || !isAddress(wallet)) {
    return NextResponse.json({ error: "The `wallet` param is not a valid address.", lanes: [] }, { status: 400 });
  }

  try {
    const res = await fetch(`${MONTRA_API}/api/wallets/${wallet.toLowerCase()}/lanes`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Montra API ${res.status}`);
    const { tokens = [] } = (await res.json()) as { tokens?: MontraTokenCard[] };
    // Only lanes paid to this wallet itself can be claimed by it (a splitter pays out separately).
    const direct = tokens
      .filter((t) => t.recipient?.toLowerCase() === wallet.toLowerCase())
      .slice(0, 50);
    if (direct.length === 0) return NextResponse.json({ lanes: [] });

    const client = montraClient();
    const { lens } = await montraAddresses();
    const views = await client.multicall({
      allowFailure: true,
      contracts: direct.map((t) => ({
        address: lens,
        abi: launchLensAbi,
        functionName: "tokenView" as const,
        args: [getAddress(t.address)] as const,
      })),
    });
    const hooks = views.map((v) => (v.status === "success" ? (v.result.key.hooks as Address) : null));
    const claimables = await client.multicall({
      allowFailure: true,
      contracts: direct.map((t, i) => ({
        address: lens,
        abi: launchLensAbi,
        functionName: "creatorClaimable" as const,
        args: [(hooks[i] ?? lens) as Address, t.poolId] as const,
      })),
    });

    const lanes = direct
      .map((t, i) => ({
        token: getAddress(t.address),
        name: t.name,
        symbol: t.symbol,
        logo: displayImage(t.imageUrl),
        poolId: t.poolId,
        hook: hooks[i],
        quote: { symbol: t.quote.symbol, decimals: t.quote.decimals, usd: t.quote.usd },
        claimable: claimables[i].status === "success" && hooks[i] ? (claimables[i].result as bigint).toString() : "0",
      }))
      .filter((l) => l.hook);

    return NextResponse.json({ lanes });
  } catch {
    return NextResponse.json({ error: "Couldn't read your creator fees right now.", lanes: [] }, { status: 502 });
  }
}
