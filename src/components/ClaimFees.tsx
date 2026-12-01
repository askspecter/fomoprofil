"use client";

import { useCallback, useEffect, useState } from "react";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { formatUnits, type Address } from "viem";
import { launchHookAbi, launchLensAbi } from "@/lib/montra/abis";
import { HOLDERS } from "@/lib/montra/launch";
import { elysiumChain, explorerTx } from "@/lib/chain";

function short(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}
function eq(a?: string, b?: string) {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

/**
 * Creator fees (Montra). Every trade pays the pool's fee in the quote asset;
 * the creator side accrues in the pool's hook. LaunchLens.creatorClaimable says
 * what claim() would pay right now (swept tab + pending + the locked seed's
 * unharvested LP fees), and only the pool's fee recipient can claim it.
 */
export function ClaimFees({
  hook,
  lens,
  poolId,
  recipient,
  recipientKind,
  token,
  quote,
}: {
  hook: Address;
  lens: Address;
  poolId: `0x${string}`;
  recipient?: string;
  recipientKind?: string | null;
  token: Address;
  quote: { symbol: string; decimals: number };
}) {
  const { address, isConnected } = useAccount();
  const publicClient = usePublicClient({ chainId: elysiumChain.id });
  const { writeContractAsync } = useWriteContract();
  const [claimable, setClaimable] = useState<bigint>(0n);
  const [busy, setBusy] = useState(false);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toHolders = recipientKind === "holders" || eq(recipient, token) || eq(recipient, HOLDERS);
  const isRecipient = eq(address, recipient);

  const load = useCallback(async () => {
    if (!publicClient) return;
    try {
      const v = await publicClient.readContract({
        address: lens,
        abi: launchLensAbi,
        functionName: "creatorClaimable",
        args: [hook, poolId],
      });
      setClaimable(v);
    } catch {
      /* ignore read errors */
    }
  }, [publicClient, lens, hook, poolId]);

  useEffect(() => {
    load();
  }, [load]);

  async function claim() {
    if (!address) return;
    setError(null);
    setBusy(true);
    try {
      const hash = await writeContractAsync({
        address: hook,
        abi: launchHookAbi,
        functionName: "claim",
        args: [poolId, address],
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
      setBusy(false);
    }
  }

  const amount = Number(formatUnits(claimable, quote.decimals));

  return (
    <section className="card p-5">
      <h2 className="text-sm font-medium text-zinc-700">Creator fees</h2>
      <p className="mt-1 text-xs text-zinc-500">
        {toHolders
          ? "This coin pays its creator fees to holders as rewards, streamed in the quote asset."
          : "Every trade pays the pool's fee in the quote asset. The creator side builds up here until the fee recipient claims it."}
      </p>

      {!toHolders && (
        <div className="mt-3 flex items-center justify-between rounded-xl border border-ink-line p-3">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-zinc-500">Claimable ({quote.symbol})</div>
            <div className="font-mono text-lg">
              {amount.toFixed(6)} {quote.symbol}
            </div>
          </div>
          <button className="btn-brand" disabled={!isRecipient || busy || claimable === 0n} onClick={claim}>
            {busy ? "Claiming…" : "Claim"}
          </button>
        </div>
      )}

      {recipient && !toHolders && (
        <p className="mt-2 text-xs text-zinc-500">
          Payable to <span className="font-mono">{short(recipient)}</span>
          {recipientKind === "splitter" ? " (a fee splitter)" : ""}.{" "}
          {isRecipient ? "This is your wallet." : "Connect that wallet to claim."}
        </p>
      )}
      {!isConnected && !toHolders && <p className="mt-2 text-xs text-zinc-500">Connect your wallet to claim.</p>}
      {txHash && (
        <a className="mt-2 block text-xs text-pink" href={explorerTx(txHash)} target="_blank" rel="noreferrer">
          ✓ Claim sent. View on explorer
        </a>
      )}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </section>
  );
}
