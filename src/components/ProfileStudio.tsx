"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { zeroAddress } from "viem";
import { QuoteAssetSelect, type QuoteAsset } from "./QuoteAssetSelect";
import { DeployButton } from "./DeployButton";
import { MintNftButton } from "./MintNftButton";
import { NftCardPreview } from "./NftCardPreview";
import { uploadLogo } from "@/lib/upload";
import { pipsLabel, windowLabel, type LaunchInput, type LaunchRow } from "@/lib/montra";

interface LaunchOptions {
  launchFee: string;
  launchEnabled: boolean;
  quoteAssets: (QuoteAsset & { decimals: number })[];
  rows: LaunchRow[];
  error?: string;
}

const HYPE_ASSET: QuoteAsset & { decimals: number } = {
  asset: zeroAddress,
  symbol: "HYPE",
  name: "Hyperliquid",
  decimals: 18,
};

/** Default fee tier for a profile coin: 2% of every trade. */
const DEFAULT_FEE_PIPS = 20_000;

/** What the user is tokenizing: their fomo.family profile, or their feed. */
export type LaunchKind = "profile" | "feed" | "nft";

/** Kind-specific copy so one studio serves every launch type. */
const KIND_COPY: Record<LaunchKind, { noun: string; Noun: string; hook: string; seedSuffix: string }> = {
  profile: {
    noun: "profile",
    Noun: "Profile",
    hook: "Who is this profile?",
    seedSuffix: "",
  },
  feed: {
    noun: "feed",
    Noun: "Feed",
    hook: "What's this feed about?",
    seedSuffix: " Feed",
  },
  nft: {
    noun: "profile",
    Noun: "NFT",
    hook: "Who is this profile?",
    seedSuffix: "",
  },
};

/** Normalize a handle for display + ticker seeding. */
function cleanHandle(raw: string): string {
  return raw.trim().replace(/^@+/, "");
}

export function ProfileStudio({
  initialHandle = "",
  initialKind = "profile",
}: {
  initialHandle?: string;
  initialKind?: LaunchKind;
}) {
  const { address } = useAccount();

  // ── What we're launching: a fomo.family profile, or a feed ──
  const [kind, setKind] = useState<LaunchKind>(initialKind);
  const copy = KIND_COPY[kind];

  // ── Profile seed inputs ──
  const [handle, setHandle] = useState(cleanHandle(initialHandle));
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [avatar, setAvatar] = useState<string>("");

  // ── Resolved fomo.family profile (real data + creator-fee wallet) ──
  const [fomo, setFomo] = useState<{
    handle: string;
    displayName: string;
    verified: boolean;
    wallet: string | null;
  } | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [feeWallet, setFeeWallet] = useState<`0x${string}` | undefined>(undefined);

  // Editable launch fields
  const [name, setName] = useState("");
  const [ticker, setTicker] = useState("");
  const [description, setDescription] = useState("");
  const [twitter, setTwitter] = useState("");
  const [website, setWebsite] = useState("");
  const [initialBuy, setInitialBuy] = useState("");
  const [feesToHolders, setFeesToHolders] = useState(false);
  const [feePips, setFeePips] = useState<number>(DEFAULT_FEE_PIPS);
  const [snipeWindow, setSnipeWindow] = useState<number>(0);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // ── Launch options (live from the factory) ──
  const [options, setOptions] = useState<LaunchOptions | null>(null);
  const [pairToken, setPairToken] = useState<string>(zeroAddress);

  useEffect(() => {
    fetch("/api/montra/launch-options", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: LaunchOptions) => setOptions(d))
      .catch(() => setOptions(null));
  }, []);

  // Prefilled via /create?handle=… (e.g. the Tokenize button on the leaderboard):
  // auto-detect the profile on first load.
  useEffect(() => {
    if (cleanHandle(initialHandle).length >= 2) detectProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const quoteAssets = useMemo(() => {
    const list = options?.quoteAssets ?? [];
    if (list.length === 0) return [HYPE_ASSET];
    return list;
  }, [options]);
  const selectedQuote =
    quoteAssets.find((q) => q.asset.toLowerCase() === pairToken.toLowerCase()) ?? quoteAssets[0];

  // Rows for the chosen quote → the fee tiers and anti-snipe windows on offer.
  const quoteRows = useMemo(
    () => (options?.rows ?? []).filter((r) => r.quote.toLowerCase() === selectedQuote.asset.toLowerCase()),
    [options, selectedQuote],
  );
  const feeTiers = useMemo(
    () => Array.from(new Set(quoteRows.map((r) => r.totalFeePips))).sort((a, b) => a - b),
    [quoteRows],
  );
  const activeFee = feeTiers.includes(feePips) ? feePips : feeTiers.includes(DEFAULT_FEE_PIPS) ? DEFAULT_FEE_PIPS : feeTiers[0];
  const snipeWindows = useMemo(
    () =>
      Array.from(new Set(quoteRows.filter((r) => r.totalFeePips === activeFee).map((r) => r.earlyBuyFeeWindow))).sort(
        (a, b) => a - b,
      ),
    [quoteRows, activeFee],
  );
  const activeWindow = snipeWindows.includes(snipeWindow) ? snipeWindow : snipeWindows[0] ?? 0;
  const row = quoteRows.find((r) => r.totalFeePips === activeFee && r.earlyBuyFeeWindow === activeWindow);

  /**
   * Detect the real fomo.family profile behind the handle: prefill name, bio
   * and avatar from live data, and capture the profile's EVM wallet so creator
   * fees route to that person at launch.
   */
  async function detectProfile() {
    const h = cleanHandle(handle);
    if (h.length < 2) {
      setDetectError("Enter your fomo.family handle first.");
      return;
    }
    setDetectError(null);
    setDetecting(true);
    try {
      const res = await fetch(`/api/fomo/${encodeURIComponent(h)}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't detect that profile.");
      const p = data.profile as {
        handle: string;
        displayName: string;
        bio: string;
        avatar: string;
        verified: boolean;
        wallets: { evm: string | null };
      };
      setFomo({ handle: p.handle, displayName: p.displayName, verified: p.verified, wallet: p.wallets.evm });
      // Prefill real profile data - everything stays editable before launch.
      if (p.displayName) {
        setDisplayName(p.displayName);
        setName((prev) => prev || `${p.displayName}${copy.seedSuffix}`);
      }
      if (p.bio) {
        setBio(p.bio);
        setDescription((prev) => prev || p.bio.split("\n")[0].slice(0, 280));
      }
      if (p.avatar) setAvatar(p.avatar);
      setFeeWallet((p.wallets.evm as `0x${string}`) ?? undefined);
    } catch (err) {
      setFomo(null);
      setFeeWallet(undefined);
      setDetectError(err instanceof Error ? err.message : "Couldn't detect that profile.");
    } finally {
      setDetecting(false);
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadLogo(file);
      setAvatar(url);
    } catch (err) {
      setDetectError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const launchInput: LaunchInput = {
    name: name.trim() || cleanHandle(handle),
    ticker: ticker.trim().toUpperCase().replace(/[^A-Z0-9]/g, ""),
    description: description.trim(),
    imageUri: avatar,
    creatorFeeRecipient: feeWallet,
    feesToHolders,
    configId: row?.id ?? 0,
    quote: selectedQuote.asset as `0x${string}`,
    quoteDecimals: selectedQuote.decimals,
    initialBuy: initialBuy && Number(initialBuy) > 0 ? initialBuy : undefined,
    twitter: twitter.trim() || undefined,
    website: website.trim() || undefined,
  };

  const canDeploy =
    launchInput.ticker.length >= 2 && launchInput.name.length >= 1 && !!row && options?.launchEnabled !== false;
  const feeHype = options?.launchFee ? Number(options.launchFee) / 1e18 : null;

  return (
    <div className="space-y-6">
      {/* ── Launch type: profile vs feed ── */}
      <div className="card p-4 sm:p-5">
        <div className="eyebrow mb-3">What do you want to tokenize?</div>
        <div className="segbar" role="tablist" aria-label="Launch type">
          {(["profile", "feed", "nft"] as LaunchKind[]).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              data-active={kind === k}
              className="segbtn"
              onClick={() => setKind(k)}
            >
              {k === "profile" ? "Fomo Profile" : k === "feed" ? "Fomo Feed" : "Fomo NFT"}
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-zinc-500">
          {kind === "profile"
            ? "Launch a coin for your fomo.family profile: your identity, avatar and bio."
            : kind === "feed"
              ? "Launch a coin for your fomo.family feed: the stream you post and curate."
              : "Mint your fomo.family profile as an NFT. Your profile. Your NFT. Your on-chain identity."}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr,0.9fr]">
      {/* ── Left: detect fomo.family profile + editable seed ── */}
      <section className="card p-5 sm:p-6">
        <div className="eyebrow">
          <span className="step-badge">1</span> Your fomo.family {copy.noun}
        </div>
        <p className="mt-3 text-sm text-zinc-600">
          Drop your fomo.family handle and detect your {copy.noun}. We pull your name, avatar and bio
          straight from fomo.family, and route creator fees to your {copy.noun}’s wallet. Everything
          stays editable before you launch.
        </p>

        <label className="mt-5 block text-xs font-semibold text-zinc-500">Handle</label>
        <div className="mt-1 flex items-center gap-2">
          <span className="text-sm text-zinc-400">@</span>
          <input
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="yourname"
            className="field"
          />
        </div>

        <button className="btn-brand mt-4 w-full" onClick={detectProfile} disabled={detecting}>
          {detecting && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
          {detecting ? "Detecting…" : fomo ? `Re-detect ${copy.noun}` : `Detect my fomo.family ${copy.noun}`}
        </button>
        {detectError && <p className="mt-2 text-xs text-red-600">{detectError}</p>}
        {fomo && (
          <div className="mt-3 rounded-xl border border-ink-line bg-white/50 p-3 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-zinc-700">
              @{fomo.handle}
              {fomo.verified && <span className="text-pink" title="Verified on fomo.family">✓</span>}
            </div>
            {fomo.wallet ? (
              <p className="mt-1 text-zinc-500">
                Creator fees route to this profile’s wallet:{" "}
                <span className="font-mono text-zinc-700">
                  {fomo.wallet.slice(0, 6)}…{fomo.wallet.slice(-4)}
                </span>
              </p>
            ) : (
              <p className="mt-1 text-amber-600">
                No EVM wallet on this profile, so fees fall back to your connected wallet.
              </p>
            )}
          </div>
        )}

        <div className="mt-4">
          <label className="block text-xs font-semibold text-zinc-500">Display name (optional)</label>
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your name" className="field mt-1" />
        </div>

        <label className="mt-3 block text-xs font-semibold text-zinc-500">Bio (optional)</label>
        <textarea
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="A line or two about you."
          rows={3}
          className="field mt-1 resize-none"
        />
        <p className="mt-2 text-[11px] text-zinc-400">
          Detect fills these from fomo.family, or type them in by hand. Set the coin name, ticker and
          avatar on the right, then launch.
        </p>
      </section>

      {/* ── Right: editable package + launch ── */}
      <section className="card p-5 sm:p-6">
        <div className="eyebrow">
          <span className="step-badge">2</span> Review and launch
        </div>

        {/* Avatar */}
        <div className="mt-4 flex items-center gap-4">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-ink-line bg-white">
            {avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatar} alt="Profile avatar" className="h-full w-full object-cover" />
            ) : (
              <span className="text-2xl">🫥</span>
            )}
          </div>
          <div className="text-sm">
            <button className="btn-ghost" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? "Uploading…" : avatar ? "Replace avatar" : "Upload avatar"}
            </button>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
            <p className="mt-1 text-[11px] text-zinc-400">PNG/JPG. Auto-compressed for on-chain use.</p>
          </div>
        </div>

        {kind !== "nft" ? (
        <>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-zinc-500">Coin name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`Your ${copy.noun} coin`} className="field mt-1" maxLength={40} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-500">Ticker</label>
            <input
              value={ticker}
              onChange={(e) => setTicker(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10))}
              placeholder="TICKER"
              className="field mt-1 font-mono"
              maxLength={10}
            />
          </div>
        </div>

        <label className="mt-3 block text-xs font-semibold text-zinc-500">One-line hook</label>
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={copy.hook} className="field mt-1" maxLength={280} />

        {/* Paired asset */}
        <label className="mt-4 block text-xs font-semibold text-zinc-500">Paired asset (quote)</label>
        <div className="mt-1">
          <QuoteAssetSelect assets={quoteAssets} value={selectedQuote.asset} onChange={setPairToken} />
        </div>

        {/* Fee tier */}
        <label className="mt-4 block text-xs font-semibold text-zinc-500">Trading fee (every buy and sell)</label>
        <div className="mt-1 flex flex-wrap gap-2">
          {feeTiers.length === 0 && <span className="text-xs text-zinc-400">{options ? "No fee tiers open for this pair." : "Loading tiers…"}</span>}
          {feeTiers.map((f) => (
            <button
              type="button"
              key={f}
              onClick={() => setFeePips(f)}
              className={`chip cursor-pointer ${activeFee === f ? "border-pink text-pink" : ""}`}
            >
              {pipsLabel(f)}
            </button>
          ))}
        </div>

        {/* Anti-snipe */}
        {snipeWindows.length > 1 && (
          <>
            <label className="mt-3 block text-xs font-semibold text-zinc-500">
              Anti-snipe fee (buys pay 99% at launch, falling to the normal fee)
            </label>
            <div className="mt-1 flex flex-wrap gap-2">
              {snipeWindows.map((w) => (
                <button
                  type="button"
                  key={w}
                  onClick={() => setSnipeWindow(w)}
                  className={`chip cursor-pointer ${activeWindow === w ? "border-pink text-pink" : ""}`}
                >
                  {windowLabel(w)}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Socials */}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-zinc-500">X / Twitter (optional)</label>
            <input value={twitter} onChange={(e) => setTwitter(e.target.value)} placeholder="https://x.com/…" className="field mt-1" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-500">Website (optional)</label>
            <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" className="field mt-1" />
          </div>
        </div>

        {/* First buy + fee route */}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-zinc-500">
              First buy ({selectedQuote.symbol}, optional)
            </label>
            <input
              value={initialBuy}
              onChange={(e) => setInitialBuy(e.target.value.replace(/[^0-9.]/g, ""))}
              placeholder="0.0"
              inputMode="decimal"
              className="field mt-1 font-mono"
            />
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm text-zinc-600">
            <input
              type="checkbox"
              checked={feesToHolders}
              onChange={(e) => setFeesToHolders(e.target.checked)}
              className="h-5 w-5 accent-pink"
            />
            Pay creator fees to holders
          </label>
        </div>

        {/* Launch summary */}
        <div className="mt-4 space-y-1 rounded-xl border border-ink-line bg-white/50 p-3 text-xs text-zinc-500">
          <div className="flex justify-between"><span>Launch type</span><span className="font-semibold text-zinc-700">Fomo {copy.Noun}</span></div>
          <div className="flex justify-between"><span>Launch model</span><span className="font-semibold text-zinc-700">Montra · Uniswap v4 pool</span></div>
          <div className="flex justify-between"><span>Liquidity</span><span className="text-zinc-700">Whole supply locked from block one</span></div>
          <div className="flex justify-between"><span>Graduation</span><span className="text-zinc-700">~16.8× the opening price</span></div>
          {activeFee != null && (
            <div className="flex justify-between"><span>Trading fee</span><span className="text-zinc-700">{pipsLabel(activeFee)}</span></div>
          )}
          {feesToHolders ? (
            <div className="flex justify-between"><span>Creator fees →</span><span className="text-zinc-700">Holders (rewards)</span></div>
          ) : feeWallet && (
            <div className="flex justify-between">
              <span>Creator fees →</span>
              <span className="font-mono text-zinc-700">{feeWallet.slice(0, 6)}…{feeWallet.slice(-4)}</span>
            </div>
          )}
          {feeHype !== null && (
            <div className="flex justify-between">
              <span>Launch fee</span>
              <span className="font-mono text-zinc-700">{feeHype === 0 ? "Free" : `${feeHype} HYPE`}</span>
            </div>
          )}
          {options?.launchEnabled === false && (
            <div className="pt-1 text-amber-600">Montra has paused new launches for now.</div>
          )}
          {options?.error && <div className="pt-1 text-amber-600">{options.error}</div>}
        </div>

        <div className="mt-4">
          <DeployButton input={launchInput} handle={cleanHandle(handle) || undefined} kind={kind} disabled={!canDeploy} />
        </div>
        </>
        ) : (
        <>
          {/* Live NFT card preview */}
          <div className="mt-4">
            <NftCardPreview
              name={name || displayName}
              handle={fomo?.handle || cleanHandle(handle)}
              avatar={avatar}
              wallet={feeWallet}
              verified={fomo?.verified}
            />
          </div>

          <div className="mt-4">
            <label className="block text-xs font-semibold text-zinc-500">NFT name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your profile NFT" className="field mt-1" maxLength={60} />
          </div>
          <label className="mt-3 block text-xs font-semibold text-zinc-500">Description (optional)</label>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={copy.hook} className="field mt-1" maxLength={280} />

          <div className="mt-4 space-y-1 rounded-xl border border-ink-line bg-white/50 p-3 text-xs text-zinc-500">
            <div className="flex justify-between"><span>Type</span><span className="font-semibold text-zinc-700">Fomo NFT · on-chain identity</span></div>
            <div className="flex justify-between"><span>Standard</span><span className="text-zinc-700">ERC-721</span></div>
            <div className="flex justify-between"><span>Chain</span><span className="text-zinc-700">Elysium</span></div>
            {feeWallet && (
              <div className="flex justify-between">
                <span>Identity wallet</span>
                <span className="font-mono text-zinc-700">{feeWallet.slice(0, 6)}…{feeWallet.slice(-4)}</span>
              </div>
            )}
          </div>

          <div className="mt-4">
            <MintNftButton ready={!!fomo} />
          </div>
        </>
        )}
      </section>
      </div>
    </div>
  );
}
