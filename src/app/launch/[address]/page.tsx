"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { isAddress, type Address } from "viem";
import { PoolTradeWidget, type PoolInfo } from "@/components/PoolTradeWidget";
import { PriceChartV2 } from "@/components/PriceChartV2";
import { ClaimFees } from "@/components/ClaimFees";
import { TokenComments } from "@/components/TokenComments";
import { explorerToken, montraTokenUrl } from "@/lib/chain";
import { pipsLabel } from "@/lib/montra/registry";

interface TokenData {
  token: string;
  name: string;
  symbol: string;
  decimals: number;
  logo: string;
  description: string;
  creator: string;
  feeRecipient: string;
  feeRecipientKind: string | null;
  quote: { address: Address; symbol: string; decimals: number; native: boolean; usd: number | null };
  price: number | null;
  priceUsd: number | null;
  marketCap: number | null;
  marketCapUsd: number | null;
  holders: number | null;
  totalFeePips: number;
  buyFeePips: number;
  stage: string;
  stageLabel: string;
  graduationProgress: number | null;
  pool: PoolInfo & { poolId: `0x${string}`; lens: Address };
  error?: string;
}

function short(a: string) {
  return a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "";
}

export default function ProfileCoinPage() {
  const params = useParams<{ address: string }>();
  const address = params?.address ?? "";
  const [data, setData] = useState<TokenData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function copyCa(value: string) {
    navigator.clipboard?.writeText(value).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => {},
    );
  }

  useEffect(() => {
    if (!address || !isAddress(address)) {
      setError("Invalid token address.");
      return;
    }
    let cancelled = false;
    fetch(`/api/montra/token?address=${address}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d.error) setError(d.error);
        else setData(d);
      })
      .catch(() => !cancelled && setError("Couldn’t load this profile coin."));
    return () => {
      cancelled = true;
    };
  }, [address]);

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 pt-16 text-center">
        <div className="card p-10">
          <p className="text-sm text-zinc-600">{error}</p>
          <Link href="/" className="btn-ghost mt-4 inline-flex">← Back to home</Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-5xl px-4 pt-14">
        <div className="card h-64 animate-pulse" />
      </div>
    );
  }

  const graduated = data.stage === "graduated";
  const progress = data.graduationProgress ?? 0;

  return (
    <div className="mx-auto max-w-5xl px-4 pt-10 sm:pt-14">
      {/* Header */}
      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-ink-line bg-white">
            {data.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={data.logo} alt={data.symbol} className="h-full w-full object-cover" />
            ) : (
              <span className="text-3xl">🫥</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-black text-zinc-900">{data.name}</h1>
              <span className="font-mono text-sm text-pink">${data.symbol}</span>
              <span className="chip">{data.stageLabel}</span>
              <span className="chip">{pipsLabel(data.totalFeePips)} fee</span>
            </div>
            {data.description && <p className="mt-1 max-w-xl text-sm text-zinc-600">{data.description}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500">
              <button
                onClick={() => copyCa(data.token)}
                className="inline-flex items-center gap-1 font-mono transition hover:text-pink"
                title="Copy contract address"
              >
                CA {short(data.token)}
                <span className="not-italic">{copied ? "✓ Copied" : "⧉"}</span>
              </button>
              <a href={explorerToken(data.token)} target="_blank" rel="noreferrer" className="hover:text-pink">
                Explorer ↗
              </a>
              <a href={montraTokenUrl(data.token)} target="_blank" rel="noreferrer" className="hover:text-pink">
                Montra ↗
              </a>
              <span>Creator {short(data.creator)}</span>
              {data.holders != null && <span>{data.holders.toLocaleString()} holders</span>}
            </div>
          </div>
        </div>

        {!graduated && (
          <div className="mt-4">
            <div className="h-2 w-full overflow-hidden rounded-full bg-black/[0.06]">
              <div
                className="h-full rounded-full bg-pink"
                style={{ width: `${Math.min(100, Math.max(2, progress * 100)).toFixed(0)}%` }}
              />
            </div>
            <div className="mt-1 text-right text-[11px] text-zinc-500">
              {(progress * 100).toFixed(1)}% to graduation
            </div>
          </div>
        )}
      </div>

      {/* Body */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr,0.85fr]">
        <div className="space-y-6">
          <PriceChartV2
            token={data.token}
            marketCapUsd={data.marketCapUsd}
            marketCapQuote={data.marketCap}
            quoteSymbol={data.quote.symbol}
          />
          <ClaimFees
            hook={data.pool.key.hooks}
            lens={data.pool.lens}
            poolId={data.pool.poolId}
            recipient={data.feeRecipient}
            recipientKind={data.feeRecipientKind}
            token={data.token as Address}
            quote={data.quote}
          />
          <TokenComments token={data.token as `0x${string}`} symbol={data.symbol} />
        </div>

        <div className="space-y-6">
          <PoolTradeWidget
            token={data.token as Address}
            symbol={data.symbol}
            quote={data.quote}
            pool={data.pool}
            buyFeePips={data.buyFeePips}
          />
        </div>
      </div>
    </div>
  );
}
