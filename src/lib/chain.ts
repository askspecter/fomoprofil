import { defineChain } from "viem";

// Read an env var but treat a set-but-empty value ("") the same as unset. `??`
// only catches null/undefined, so an empty Vercel env var would otherwise slip
// through - and `Number("")` is 0, which produces an invalid chain id, a broken
// wagmi client, and the "undefined is not an object (evaluating 'e.uid')" crash
// in RainbowKit. This guards every network value against that.
function env(name: string, fallback: string): string {
  const v = process.env[name as keyof NodeJS.ProcessEnv] as string | undefined;
  return v && v.trim() ? v.trim() : fallback;
}

const DEFAULT_CHAIN_ID = 99901;
const parsedChainId = Number(env("NEXT_PUBLIC_CHAIN_ID", String(DEFAULT_CHAIN_ID)));
const CHAIN_ID =
  Number.isInteger(parsedChainId) && parsedChainId > 0 ? parsedChainId : DEFAULT_CHAIN_ID;

// The Montra RPC is the default on purpose: direct access to Elysium's sequencer
// is limited, so a plain Elysium RPC cannot reliably send transactions. The
// Montra RPC reads from Elysium nodes and forwards Montra launches, trades and
// claims into Elysium's inbox on HyperEVM (https://montramarkets.xyz/docs/rpc).
const RPC_URL = env("NEXT_PUBLIC_RPC_URL", "https://rpc.montramarkets.xyz");
const EXPLORER_URL = env("NEXT_PUBLIC_EXPLORER_URL", "https://elysium.kinetiq.xyz/explorer");

/**
 * Elysium - Kinetiq's Hyperliquid L2 (Arbitrum Orbit, settles to HyperEVM).
 *  - Chain ID: 99901
 *  - Native currency: HYPE (18 decimals)
 *  - Multicall3 at the canonical address
 *
 * Sources: montramarkets.xyz/docs/elysium + /docs/rpc, chainlist, Quicknode.
 */
export const elysiumChain = defineChain({
  id: CHAIN_ID,
  name: "Elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: {
    default: { http: [RPC_URL] },
  },
  blockExplorers: {
    default: { name: "Elysium Explorer", url: EXPLORER_URL },
  },
  contracts: {
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
  // Read by RainbowKit for the network badge and chain switcher.
  iconUrl: "/elysium.jpg",
  iconBackground: "#0b1f24",
});

/** Path of the Elysium logo in /public. */
export const ELYSIUM_LOGO = "/elysium.jpg";

export const explorerUrl = EXPLORER_URL;

export function explorerTx(hash: string): string {
  return `${explorerUrl}/tx/${hash}`;
}

export function explorerAddress(address: string): string {
  return `${explorerUrl}/address/${address}`;
}

/** A token's explorer page (the address page works on every explorer flavour). */
export function explorerToken(address: string): string {
  return explorerAddress(address);
}

/** A token's own market page on Montra. */
export function montraTokenUrl(address: string): string {
  return `https://montramarkets.xyz/token/${address.toLowerCase()}`;
}
