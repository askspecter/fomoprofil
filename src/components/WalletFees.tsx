"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { formatUnits, type Address } from "viem";
import { launchHookAbi } from "@/lib/montra/abis";
import { elysiumChain, explorerTx } from "@/lib/chain";

interface Lane {
  token: Address;
  name: string;
  symbol: string;
  logo: string;
  poolId: `0x${string}`;
  hook: Address;
  quote: { symbol: string; decimals: number; usd: number | null };
  claimable: string;
}

/**
 * The connected wallet's creator fees across every Montra pool that pays it,
 * with a claim button per pool (LaunchHook.claim, recipient only).
 */
export function WalletFees() {
  const { address } = useAccount();
  const publicClient = usePublicClient({ chainId: elysiumChain.id });
  const { writeContractAsync } = useWriteContract();
  const [lanes, setLanes] = useState<Lane[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!address) return;
    fetch(`/api/montra/fees?wallet=${address}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        setLanes(d.lanes ?? []);
        if (d.error) setError(d.error);
      })
      .catch(() => setLanes([]));
  }, [address]);

  useEffect(() => {
    load();
  }, [load]);

  async function claim(lane: Lane) {
    if (!address) return;
    setError(null);
    setBusy(lane.poolId);
    try {
      const hash = await writeContractAsync({
        address: lane.hook,
        abi: launchHookAbi,
        functionName: "claim",
        args: [lane.poolId, address],
        chainId: elysiumChain.id,
      });
      setTxHash(hash);
      publicClient
        ?.waitForTransactionReceipt({ hash, timeout: 5 * 60_000 })
        .catch(() => null)
        .finally(load);
    } catch (err) {
      setError(err instanceof Error ? err.message.split("\n")[0] : "Claim failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card p-5">
      <h2 className="text-sm font-medium text-zinc-700">Creator fees</h2>
      <p className="mt-1 text-xs text-zinc-500">
        Fees from every Montra pool that pays this wallet, in each pool&apos;s quote asset.
      </p>

      {lanes === null ? (
        <div className="mt-3 h-16 animate-pulse rounded-xl bg-black/[0.04]" />
      ) : lanes.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">No pools pay creator fees to this wallet yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {lanes.map((l) => {
            const amount = Number(formatUnits(BigInt(l.claimable), l.quote.decimals));
            return (
              <li key={l.poolId} className="flex items-center gap-3 rounded-xl border border-ink-line p-3">
                <Link href={`/launch/${l.token}`} className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-ink-line bg-white">
                    {l.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={l.logo} alt={l.symbol} className="h-full w-full object-cover" />
                    ) : (
                      <span>🫥</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-zinc-900">${l.symbol}</div>
                    <div className="font-mono text-xs text-zinc-600">
                      {amount.toFixed(6)} {l.quote.symbol}
                    </div>
                  </div>
                </Link>
                <button
                  className="btn-brand shrink-0"
                  disabled={busy !== null || BigInt(l.claimable) === 0n}
                  onClick={() => claim(l)}
                >
                  {busy === l.poolId ? "Claiming…" : "Claim"}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {txHash && (
        <a className="mt-2 block text-xs text-pink" href={explorerTx(txHash)} target="_blank" rel="noreferrer">
          ✓ Claim sent. View on explorer
        </a>
      )}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </section>
  );
}
