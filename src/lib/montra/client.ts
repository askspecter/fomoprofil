import { createPublicClient, http, stringToHex, zeroAddress, type Address, type PublicClient } from "viem";
import { elysiumChain } from "../chain";
import { launchpadRegistryAbi } from "./abis";
import { MONTRA } from "./registry";

/**
 * Shared read-only client for Elysium. `batch: true` collapses concurrent
 * eth_calls into one JSON-RPC request (the Montra RPC accepts batches of up to
 * 50), and the retries ride out short rate-limit windows.
 */
let cached: PublicClient | null = null;

export function montraClient(): PublicClient {
  if (!cached) {
    cached = createPublicClient({
      chain: elysiumChain,
      transport: http(undefined, { batch: { batchSize: 40 }, retryCount: 4, retryDelay: 600 }),
    }) as PublicClient;
  }
  return cached;
}

/** Addresses read from the registry, refreshed at most every 10 minutes. */
let addrCache: { at: number; value: { factory: Address; router: Address; lens: Address } } | null = null;

/**
 * The registry is the source of truth: the lens is replaceable and the router
 * can be re-pointed, so read them by name instead of trusting a hard-coded
 * address forever. Falls back to the known addresses on any read failure.
 */
export async function montraAddresses(): Promise<{ factory: Address; router: Address; lens: Address }> {
  if (addrCache && Date.now() - addrCache.at < 10 * 60_000) return addrCache.value;
  const fallback = { factory: MONTRA.factory, router: MONTRA.router, lens: MONTRA.lens };
  try {
    const client = montraClient();
    const get = (key: string) =>
      client.readContract({
        address: MONTRA.registry,
        abi: launchpadRegistryAbi,
        functionName: "get",
        args: [stringToHex(key, { size: 32 })],
      }) as Promise<Address>;
    const [factory, router, lens] = await Promise.all([get("factory"), get("router"), get("lens")]);
    const value = {
      factory: factory && factory !== zeroAddress ? factory : fallback.factory,
      router: router && router !== zeroAddress ? router : fallback.router,
      lens: lens && lens !== zeroAddress ? lens : fallback.lens,
    };
    addrCache = { at: Date.now(), value };
    return value;
  } catch {
    return fallback;
  }
}
