"use client";

import { useState } from "react";
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from "wagmi";
import { BaseError, ContractFunctionRevertedError, erc20Abi, parseEventLogs, type Abi } from "viem";
import { prepareLaunch, type LaunchInput } from "@/lib/montra";
import { launchFactoryAbi } from "@/lib/montra/abis";
import { storeMontraMetadata } from "@/lib/montra/metadata";
import { toOnchainLogo } from "@/lib/upload";
import { elysiumChain, explorerTx } from "@/lib/chain";

/**
 * Deploy path (Montra): store the image + metadata with Montra, prepare the
 * LaunchFactory.launch() call, let the user's wallet sign it, then parse the
 * receipt's TokenLaunched event for the new token and record it to the feed.
 */
export function DeployButton({
  input,
  handle,
  kind = "profile",
  disabled,
}: {
  input: LaunchInput;
  handle?: string;
  kind?: "profile" | "feed";
  disabled?: boolean;
}) {
  const { address, isConnected, chainId } = useAccount();
  const publicClient = usePublicClient({ chainId: elysiumChain.id });
  const { switchChainAsync, isPending: switching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const [status, setStatus] = useState<"idle" | "preparing" | "approving" | "signing" | "sent" | "error">("idle");
  const [txHash, setTxHash] = useState<string | null>(null);
  const [tokenAddress, setTokenAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  async function recordLaunch(hash: `0x${string}`, logo: string) {
    try {
      if (!publicClient || !address) return;
      // Sends reach Elysium through its inbox, usually within 30 seconds.
      const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 5 * 60_000 });
      const [launched] = parseEventLogs({ abi: launchFactoryAbi, eventName: "TokenLaunched", logs: receipt.logs });
      if (!launched?.args.token) return;
      const { token, poolId } = launched.args;
      setTokenAddress(token);
      await fetch("/api/launches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token,
          poolId,
          name: input.name,
          symbol: input.ticker,
          logo,
          handle,
          kind,
          twitter: input.twitter,
          telegram: input.telegram,
          website: input.website,
          deployer: address,
          txHash: hash,
        }),
      });
    } catch {
      // best-effort: the feed record is non-critical
    }
  }

  function revertReason(err: unknown): string {
    if (err instanceof BaseError) {
      const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
      if (revert instanceof ContractFunctionRevertedError) {
        const name = revert.data?.errorName;
        if (name) return `${name}${revert.reason ? `: ${revert.reason}` : ""}`;
        if (revert.reason) return revert.reason;
      }
      return err.shortMessage || err.message;
    }
    return err instanceof Error ? err.message.split("\n")[0] : "unknown error";
  }

  async function deploy() {
    setError(null);
    setWarnings([]);
    if (!address) return;
    try {
      if (chainId !== elysiumChain.id) {
        try {
          await switchChainAsync({ chainId: elysiumChain.id });
        } catch {
          throw new Error(
            `Your wallet must be on ${elysiumChain.name} (chain ${elysiumChain.id}). ` +
              `Switch your wallet to Elysium, then try again.`,
          );
        }
      }
      setStatus("preparing");

      // The on-chain logo must be a short URL: a data-URI avatar would blow
      // Montra's 8 KiB transaction cap. Store it, then hand it to Montra so the
      // token gets an IPFS-pinned image + metadata document like any Montra launch.
      const hostedLogo = await toOnchainLogo(input.imageUri);
      const description = (input.description ?? "").slice(0, 500);
      const stored = await storeMontraMetadata({
        imageUrl: hostedLogo,
        name: input.name,
        symbol: input.ticker,
        description,
        website: input.website,
        twitter: input.twitter,
        telegram: input.telegram,
      });
      const safeInput: LaunchInput = {
        ...input,
        imageUri: stored?.imageUri ?? hostedLogo,
        metadataURI: stored?.metadataUri ?? "",
        description,
      };

      const plan = await prepareLaunch(safeInput, address);
      setWarnings(plan.warnings);

      // ERC-20 quote with a first buy: the factory pulls it, so approve first.
      if (plan.approval && publicClient) {
        const allowance = await publicClient.readContract({
          address: plan.approval.token,
          abi: erc20Abi,
          functionName: "allowance",
          args: [address, plan.approval.spender],
        });
        if (allowance < plan.approval.amount) {
          setStatus("approving");
          const approveHash = await writeContractAsync({
            address: plan.approval.token,
            abi: erc20Abi,
            functionName: "approve",
            args: [plan.approval.spender, plan.approval.amount],
            chainId: elysiumChain.id,
          });
          await publicClient.waitForTransactionReceipt({ hash: approveHash, timeout: 5 * 60_000 });
          setStatus("preparing");
        }
      }

      if (publicClient) {
        try {
          await publicClient.simulateContract({
            account: address,
            address: plan.address,
            abi: plan.abi as Abi,
            functionName: plan.functionName,
            args: plan.args as unknown[],
            value: plan.value,
          });
        } catch (simErr) {
          throw new Error("This launch would revert on-chain. Reason: " + revertReason(simErr));
        }
      }

      setStatus("signing");
      const hash = await writeContractAsync({
        address: plan.address,
        abi: plan.abi as Abi,
        functionName: plan.functionName,
        args: plan.args as unknown[],
        value: plan.value,
        chainId: elysiumChain.id,
      });
      setTxHash(hash);
      setStatus("sent");
      void recordLaunch(hash, hostedLogo || safeInput.imageUri);
    } catch (err) {
      setStatus("error");
      setError(err instanceof Error ? err.message : "Transaction failed.");
    }
  }

  if (status === "sent" && txHash) {
    return (
      <div className="space-y-2">
        <a className="btn-brand w-full" href={explorerTx(txHash)} target="_blank" rel="noreferrer">
          ✓ {kind === "feed" ? "Feed" : "Profile"} launched. View on explorer
        </a>
        {tokenAddress ? (
          <a href={`/launch/${tokenAddress}`} className="btn-ghost w-full">
            Open your {kind} coin →
          </a>
        ) : (
          <p className="text-center text-xs text-zinc-500">
            Landing on Elysium (usually under 30 seconds)…
          </p>
        )}
      </div>
    );
  }

  if (isConnected && chainId !== elysiumChain.id) {
    return (
      <div className="space-y-2">
        <button
          className="btn-brand w-full"
          disabled={switching}
          onClick={async () => {
            try {
              await switchChainAsync({ chainId: elysiumChain.id });
            } catch {
              /* user rejected or wallet still on another network */
            }
          }}
        >
          {switching ? "Switching…" : "Switch to Elysium"}
        </button>
        <p className="text-xs text-zinc-500">
          This app runs on {elysiumChain.name} (chain {elysiumChain.id}, gas in HYPE). Switch to launch.
        </p>
      </div>
    );
  }

  const blocked = disabled || !isConnected;
  const busy = status === "preparing" || status === "signing" || status === "approving";
  const label =
    status === "preparing"
      ? "Preparing launch…"
      : status === "approving"
        ? "Approve the first buy…"
        : status === "signing"
          ? "Sign in your wallet…"
          : kind === "feed"
            ? "Launch feed"
            : "Launch profile";

  return (
    <div className="space-y-2">
      {warnings.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-ember/30 bg-ember/[0.06] p-3 text-xs text-pink">
          {warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}
      <button className="btn-brand w-full" disabled={blocked || busy} onClick={deploy}>
        {busy && (
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
        )}
        {label}
      </button>
      {!isConnected && <p className="text-xs text-zinc-500">Connect your wallet to launch.</p>}
      {error && <p className="whitespace-pre-wrap text-xs text-red-600">{error}</p>}
    </div>
  );
}
