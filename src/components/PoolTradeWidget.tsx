"use client";

import { useEffect, useState } from "react";
import { useAccount, useBalance, usePublicClient, useReadContract, useWriteContract } from "wagmi";
import { erc20Abi, formatUnits, parseUnits, zeroAddress, type Address } from "viem";
import { launchRouterAbi } from "@/lib/montra/abis";
import { elysiumChain, explorerTx } from "@/lib/chain";

export interface PoolInfo {
  router: Address;
  quoteIsCurrency0: boolean;
  key: { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
}

/**
 * Buy/sell a Montra token in its Uniswap v4 pool through Montra's LaunchRouter:
 * quoteExactIn (an eth_call that runs and undoes the swap, so the estimate is
 * exactly what the trade pays out after every fee) and swapExactIn with a
 * minimum and a deadline. Spec: https://montramarkets.xyz/docs/build#trade
 */
export function PoolTradeWidget({
  token,
  symbol,
  quote,
  pool,
  buyFeePips,
}: {
  token: Address;
  symbol: string;
  quote: { address: Address; symbol: string; decimals: number };
  pool: PoolInfo;
  buyFeePips?: number;
}) {
  const { address, isConnected } = useAccount();
  const publicClient = usePublicClient({ chainId: elysiumChain.id });
  const { writeContractAsync } = useWriteContract();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(5);
  const [status, setStatus] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [step, setStep] = useState<string>("");
  const [txHash, setTxHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<bigint | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const isNative = quote.address === zeroAddress;
  const tokenDecimals = 18;

  const { data: nativeBal, refetch: refetchNative } = useBalance({
    address,
    chainId: elysiumChain.id,
    query: { enabled: !!address && isNative },
  });
  const { data: quoteBalRaw, refetch: refetchQuote } = useReadContract({
    address: quote.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: elysiumChain.id,
    query: { enabled: !!address && !isNative },
  });
  const { data: tokenBalRaw, refetch: refetchToken } = useReadContract({
    address: token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: elysiumChain.id,
    query: { enabled: !!address },
  });

  const quoteBalWei = isNative ? nativeBal?.value ?? 0n : (quoteBalRaw as bigint | undefined) ?? 0n;
  const tokenBalWei = (tokenBalRaw as bigint | undefined) ?? 0n;
  const inDecimals = side === "buy" ? quote.decimals : tokenDecimals;
  const outDecimals = side === "buy" ? tokenDecimals : quote.decimals;
  const balanceWei = side === "buy" ? quoteBalWei : tokenBalWei;
  const balanceSymbol = side === "buy" ? quote.symbol : symbol;

  function parsedAmount(): bigint | null {
    try {
      if (!amount || Number(amount) <= 0) return null;
      return parseUnits(amount, inDecimals);
    } catch {
      return null;
    }
  }
  const amountIn = parsedAmount();
  const insufficient = amountIn != null && amountIn > balanceWei && isConnected;

  // A buy swaps from the quote's side: zeroForOne == quoteIsCurrency0.
  const zeroForOne = side === "buy" ? pool.quoteIsCurrency0 : !pool.quoteIsCurrency0;
  const key = pool.key;

  // Live quote from the router (debounced).
  useEffect(() => {
    setEstimate(null);
    setQuoteError(null);
    if (!publicClient || amountIn == null) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const { result } = await publicClient.simulateContract({
          address: pool.router,
          abi: launchRouterAbi,
          functionName: "quoteExactIn",
          args: [key, zeroForOne, amountIn],
        });
        if (!cancelled) setEstimate(result as bigint);
      } catch {
        if (!cancelled) setQuoteError("Couldn't quote this trade right now.");
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, side, publicClient, pool.router]);

  function fmt(wei: bigint, decimals: number) {
    const x = Number(formatUnits(wei, decimals));
    if (x === 0) return "0";
    if (x >= 1) return x.toLocaleString(undefined, { maximumFractionDigits: 4 });
    return x.toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
  }

  function setMax() {
    if (side === "buy" && isNative) {
      // Leave a little HYPE for gas.
      const reserve = parseUnits("0.002", 18);
      setAmount(formatUnits(quoteBalWei > reserve ? quoteBalWei - reserve : 0n, 18));
    } else {
      setAmount(formatUnits(balanceWei, inDecimals));
    }
  }

  async function ensureAllowance(erc20: Address, amountNeeded: bigint) {
    if (!publicClient || !address) return;
    const allowance = await publicClient.readContract({
      address: erc20,
      abi: erc20Abi,
      functionName: "allowance",
      args: [address, pool.router],
    });
    if (allowance >= amountNeeded) return;
    setStep("Approve in your wallet…");
    const hash = await writeContractAsync({
      address: erc20,
      abi: erc20Abi,
      functionName: "approve",
      args: [pool.router, amountNeeded],
      chainId: elysiumChain.id,
    });
    setStep("Waiting for the approval to land…");
    await publicClient.waitForTransactionReceipt({ hash, timeout: 5 * 60_000 });
  }

  async function trade() {
    setError(null);
    if (!address || !publicClient || amountIn == null) return;
    try {
      setStatus("busy");
      // Fresh quote right before signing, so the minimum is current.
      setStep("Quoting…");
      const { result: out } = await publicClient.simulateContract({
        address: pool.router,
        abi: launchRouterAbi,
        functionName: "quoteExactIn",
        args: [key, zeroForOne, amountIn],
      });
      const minAmountOut = ((out as bigint) * BigInt(10_000 - slippage * 100)) / 10_000n;

      const input = zeroForOne ? key.currency0 : key.currency1;
      if (input !== zeroAddress) await ensureAllowance(input, amountIn);

      setStep("Confirm in your wallet…");
      const hash = await writeContractAsync({
        address: pool.router,
        abi: launchRouterAbi,
        functionName: "swapExactIn",
        args: [
          {
            key,
            zeroForOne,
            amountIn,
            minAmountOut,
            recipient: address,
            deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
          },
        ],
        value: input === zeroAddress ? amountIn : 0n,
        chainId: elysiumChain.id,
      });

      setTxHash(hash);
      setStatus("done");
      setStep("");
      setAmount("");
      publicClient
        .waitForTransactionReceipt({ hash, timeout: 5 * 60_000 })
        .catch(() => null)
        .finally(() => {
          refetchNative();
          refetchQuote();
          refetchToken();
        });
    } catch (err) {
      setStatus("error");
      setStep("");
      setError(err instanceof Error ? err.message.split("\n")[0] : "Trade failed.");
    }
  }

  const antiSnipe = buyFeePips != null && buyFeePips > 100_000;

  return (
    <div className="card p-4">
      <div className="mb-3 flex gap-2">
        {(["buy", "sell"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setSide(s)}
            className={`btn flex-1 rounded-lg py-2 text-sm font-semibold ${side === s ? "bg-pink text-white" : "border border-ink-line text-zinc-700"}`}
          >
            {s === "buy" ? "Buy" : "Sell"}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between text-xs text-zinc-500">
        <span>{side === "buy" ? `Amount in ${quote.symbol}` : `Amount in ${symbol}`}</span>
        {isConnected && (
          <span>
            Balance: <span className="font-mono text-zinc-700">{fmt(balanceWei, inDecimals)}</span> {balanceSymbol}
          </span>
        )}
      </div>
      <div className="mt-1 flex items-stretch gap-2">
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
          placeholder="0.0"
          inputMode="decimal"
          className="w-full rounded-lg border border-ink-line bg-white/70 px-3 py-2 font-mono text-sm outline-none focus:border-pink"
        />
        {isConnected && (
          <button onClick={setMax} className="btn-ghost shrink-0 !px-3 text-xs" disabled={balanceWei === 0n}>
            Max
          </button>
        )}
      </div>

      {estimate != null && (
        <p className="mt-2 text-xs text-zinc-600">
          ≈ {fmt(estimate, outDecimals)} {side === "buy" ? symbol : quote.symbol}{" "}
          <span className="text-zinc-400">(after fees)</span>
        </p>
      )}
      {quoteError && amountIn != null && <p className="mt-2 text-xs text-amber-600">{quoteError}</p>}
      {insufficient && <p className="mt-2 text-xs text-red-600">Insufficient {balanceSymbol} balance.</p>}
      {antiSnipe && side === "buy" && (
        <p className="mt-2 text-xs text-amber-600">
          Anti-snipe window: buys pay {(buyFeePips! / 10_000).toFixed(1)}% right now, falling to the normal fee.
        </p>
      )}

      <div className="mt-3 flex items-center gap-2 text-xs text-zinc-500">
        <span>Slippage</span>
        {[1, 5, 10].map((s) => (
          <button
            key={s}
            onClick={() => setSlippage(s)}
            className={`chip cursor-pointer ${slippage === s ? "border-pink text-pink" : ""}`}
          >
            {s}%
          </button>
        ))}
      </div>

      <button
        className="btn-brand mt-3 w-full"
        disabled={!isConnected || status === "busy" || amountIn == null || insufficient}
        onClick={trade}
      >
        {status === "busy"
          ? step || "Confirm in wallet…"
          : insufficient
            ? `Insufficient ${balanceSymbol}`
            : side === "buy"
              ? `Buy ${symbol}`
              : `Sell ${symbol}`}
      </button>

      {!isConnected && <p className="mt-2 text-xs text-zinc-500">Connect your wallet to trade.</p>}
      {status === "done" && txHash && (
        <a className="mt-2 block text-xs text-pink" href={explorerTx(txHash)} target="_blank" rel="noreferrer">
          ✓ Trade sent. It lands on Elysium in about 30 seconds. View on explorer
        </a>
      )}
      {error && <p className="mt-2 whitespace-pre-wrap text-xs text-red-600">{error}</p>}
      <p className="mt-2 text-[10px] text-zinc-500">
        Trades settle in the token&apos;s Montra pool on Uniswap v4. Sends reach Elysium through its inbox, so
        set slippage as you would on a public mempool.
      </p>
    </div>
  );
}
