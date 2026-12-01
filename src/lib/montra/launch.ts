import {
  getAddress,
  isAddress,
  parseUnits,
  toHex,
  zeroAddress,
  zeroHash,
  type Abi,
  type Address,
} from "viem";
import { launchFactoryAbi } from "./abis";
import { montraAddresses, montraClient } from "./client";
import { pipsLabel } from "./registry";
import type { LaunchInput, LaunchPlan } from "./types";

/** Montra's HOLDERS sentinel: naming address(1) pays the creator side to the token's holders. */
export const HOLDERS = "0x0000000000000000000000000000000000000001" as Address;

/** Reject if a promise takes too long, so a saturated RPC can't hang the UI. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("Elysium is busy right now. Try the launch again.")), ms),
    ),
  ]);
}

/** Keep on-chain strings short: Montra's RPC caps a transaction at 8 KiB. */
function clip(s: string | undefined, max: number): string {
  return (s ?? "").trim().slice(0, max);
}

/** Only http(s) and ipfs links are rendered by terminals; drop anything else. */
function link(s: string | undefined): string {
  const v = clip(s, 200);
  return /^(https?:\/\/|ipfs:\/\/)/i.test(v) ? v : "";
}

/**
 * Prepare a Montra launch: one LaunchFactory.launch() call creates the token,
 * its Uniswap v4 pool with the whole supply locked as liquidity, and the
 * creator's optional first buy — all in one transaction, so nothing can trade
 * ahead of it. No bonding curve and no migration: the pool is the market for life.
 *
 * Spec: https://montramarkets.xyz/docs/build#launch-a-token
 */
export async function prepareLaunch(input: LaunchInput, account: Address): Promise<LaunchPlan> {
  const client = montraClient();
  const { factory } = await montraAddresses();
  const warnings: string[] = [];

  const [launchFee, launchEnabled, row] = await withTimeout(
    Promise.all([
      client.readContract({ address: factory, abi: launchFactoryAbi, functionName: "launchFee" }),
      client.readContract({ address: factory, abi: launchFactoryAbi, functionName: "launchEnabled" }),
      client.readContract({
        address: factory,
        abi: launchFactoryAbi,
        functionName: "getConfig",
        args: [BigInt(input.configId)],
      }),
    ]),
    25_000,
  );
  if (!launchEnabled) throw new Error("Montra has paused new launches for now. Try again later.");
  if (!row.enabled) throw new Error("That fee tier was just switched off on Montra. Pick another and try again.");

  const quote = getAddress(row.quote);
  const isNative = quote === zeroAddress;

  // Where the creator side of the fee goes. Empty arrays = the signing wallet.
  let feeRecipients: Address[] = [];
  let feeShares: number[] = [];
  const requested = input.creatorFeeRecipient;
  if (input.feesToHolders) {
    feeRecipients = [HOLDERS];
    feeShares = [10_000];
    warnings.push("Creator fees go to this coin's holders as rewards, and the fee is locked for good.");
  } else if (requested && isAddress(requested) && requested !== zeroAddress && getAddress(requested) !== account) {
    feeRecipients = [getAddress(requested)];
    feeShares = [10_000];
    warnings.push(
      `Creator fees for this launch go to the fomo.family profile's wallet (${getAddress(requested)}), ` +
        `not the wallet that signs the launch.`,
    );
  }

  const firstBuyAmount =
    input.initialBuy && Number(input.initialBuy) > 0 ? parseUnits(input.initialBuy, input.quoteDecimals) : 0n;

  const params = {
    name: clip(input.name, 64),
    symbol: clip(input.ticker, 16),
    metadataURI: clip(input.metadataURI, 200),
    profile: {
      logo: link(input.imageUri),
      description: clip(input.description, 500),
      socials: {
        telegram: link(input.telegram),
        twitter: link(input.twitter),
        discord: "",
        website: link(input.website),
        extra: "",
      },
    },
    configId: BigInt(input.configId),
    supply: 0n, // the row's own (1e9 tokens)
    salt: toHex(crypto.getRandomValues(new Uint8Array(32))),
    feeRecipients,
    feeShares,
    firstBuyAmount,
    // The first buy lands inside the launch transaction, before anyone can trade,
    // so it cannot be front-run: accept any output.
    firstBuyMinOut: 0n,
    permit: { deadline: 0n, v: 0, r: zeroHash, s: zeroHash },
  } as const;

  const value = isNative ? launchFee + firstBuyAmount : launchFee;
  const approval =
    !isNative && firstBuyAmount > 0n ? { token: quote, spender: factory, amount: firstBuyAmount } : undefined;

  const buyNote = firstBuyAmount > 0n ? ` + first buy ${input.initialBuy}` : "";
  return {
    address: factory,
    abi: launchFactoryAbi as Abi,
    functionName: "launch",
    args: [params],
    value,
    approval,
    summary: `Launch "${params.name}" ($${params.symbol}) on Montra, ${pipsLabel(row.totalFeePips)} fee tier${buyNote}.`,
    warnings,
  };
}
