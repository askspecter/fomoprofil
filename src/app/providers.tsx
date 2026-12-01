"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { WagmiProvider, http, useReconnect } from "wagmi";
import { RainbowKitProvider, getDefaultConfig, darkTheme } from "@rainbow-me/rainbowkit";
import {
  injectedWallet,
  metaMaskWallet,
  rainbowWallet,
  walletConnectWallet,
} from "@rainbow-me/rainbowkit/wallets";
import { elysiumChain } from "@/lib/chain";

// Wallet connect - RainbowKit + wagmi v2. RainbowKit's modal gives MetaMask /
// Browser Wallet / Rainbow / WalletConnect. WalletConnect negotiates an
// EVM-only (eip155) session, so multi-chain wallets connect on Elysium. The
// chain's RPC is the Montra RPC, which wallets also use to send: Elysium takes
// transactions through its inbox, and the Montra RPC forwards Montra's there.
//
// Stability depends on TWO things, both in place:
//   1. next.config.js webpack aliases stub the Coinbase/Base account SDKs that
//      wagmi's connector barrel eagerly imports.
//   2. NO viem `overrides` in package.json - WalletConnect keeps its own nested
//      viem. Forcing a single viem broke WalletConnect and crashed the app.
// And "@rainbow-me/rainbowkit/styles.css" is imported in layout.tsx.
const wagmiConfig = getDefaultConfig({
  appName: "Vibz",
  projectId: process.env.NEXT_PUBLIC_WC_PROJECT_ID || "fomo_missing_wc_project_id",
  chains: [elysiumChain],
  transports: {
    [elysiumChain.id]: http(undefined, { batch: { batchSize: 40 }, retryCount: 4, retryDelay: 600 }),
  },
  ssr: true,
  wallets: [
    {
      groupName: "Popular",
      wallets: [metaMaskWallet, injectedWallet, rainbowWallet, walletConnectWallet],
    },
  ],
});

// Cinematic monochrome dark theme to match the Vibz white monogram.
const fomoTheme = darkTheme({
  accentColor: "#f4f1ea",
  accentColorForeground: "#0a0908",
  borderRadius: "large",
  overlayBlur: "small",
  fontStack: "system",
});

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  // reconnectOnMount={false} is the crash fix. getDefaultConfig defaults it to
  // true, which auto-reconnects to a wallet stored from a previous visit. When
  // that wallet is on an unsupported chain, usePublicClient() resolves to
  // undefined and RainbowKit's transaction store throws "undefined is not an
  // object (evaluating 'e.uid')", blanking the app on mobile Safari. We
  // reconnect post-hydration instead (AutoReconnect below), which is safe.
  return (
    <WagmiProvider config={wagmiConfig} reconnectOnMount={false}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider theme={fomoTheme} modalSize="compact">
          <AutoReconnect />
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

/** Reconnect the last-used wallet AFTER mount (once), avoiding the SSR crash. */
function AutoReconnect() {
  const { reconnect } = useReconnect();
  useEffect(() => {
    try {
      reconnect();
    } catch {
      /* ignore */
    }
  }, [reconnect]);
  return null;
}
