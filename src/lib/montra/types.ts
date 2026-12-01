import type { Abi, Address } from "viem";

/**
 * Quote assets the AI drafter may suggest. The launch form only ever offers
 * the quotes Montra has enabled on-chain (read live from the factory's config
 * rows), so this list is advisory.
 */
export type QuoteAsset = "HYPE" | "KNTQ";

export const QUOTE_ASSETS: QuoteAsset[] = ["HYPE", "KNTQ"];

/** The user-facing form that feeds a Montra launch. */
export interface LaunchInput {
  /** Profile token name (usually the person's display name). */
  name: string;
  /** Ticker, derived from the fomo.family handle. */
  ticker: string;
  description: string;
  /** The avatar: a hosted https/ipfs URL (data: URIs are uploaded first). */
  imageUri: string;
  /**
   * Where the creator side of the pool's fee goes. Set to the fomo.family
   * profile's resolved EVM wallet so fees route to that person; when unset the
   * launching wallet is the recipient.
   */
  creatorFeeRecipient?: Address;
  /** Pay the creator side to the token's holders instead (Montra holder rewards). */
  feesToHolders?: boolean;
  /** Factory config row (one fee tier + anti-snipe setting for one quote asset). */
  configId: number;
  /** Quote asset of the row; zero address = native HYPE. */
  quote: Address;
  /** Decimals of the quote asset. */
  quoteDecimals: number;
  /** Optional first buy, in whole quote units (e.g. "0.5" HYPE). */
  initialBuy?: string;
  // Social links, written into the token's on-chain profile.
  twitter?: string;
  telegram?: string;
  website?: string;
  /** Montra metadata document URI (ipfs:// or https://), when one was stored. */
  metadataURI?: string;
}

/**
 * An executable launch plan. Executed via wallet writeContract so the wallet
 * shows a rich, decoded confirmation.
 */
export interface LaunchPlan {
  address: Address;
  abi: Abi;
  functionName: "launch";
  args: readonly unknown[];
  value: bigint;
  /** An ERC-20 first buy is pulled by the factory: approve this first. */
  approval?: { token: Address; spender: Address; amount: bigint };
  summary: string;
  warnings: string[];
}

/** A launchable factory row, as the create form shows it. */
export interface LaunchRow {
  id: number;
  quote: Address;
  totalFeePips: number;
  earlyBuyFeeStartPips: number;
  earlyBuyFeeWindow: number;
}
