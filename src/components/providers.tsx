"use client";

import * as React from "react";
import {
  RainbowKitProvider,
  connectorsForWallets,
  darkTheme,
  type Wallet,
} from "@rainbow-me/rainbowkit";
import {
  injectedWallet,
  metaMaskWallet,
  coinbaseWallet,
  rainbowWallet,
  walletConnectWallet,
} from "@rainbow-me/rainbowkit/wallets";
import { WagmiProvider, createConfig, http, createConnector } from "wagmi";
import { mock } from "wagmi/connectors";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { ACTIVE_CHAIN, IS_LOCAL } from "@/lib/chain/config";
import "@rainbow-me/rainbowkit/styles.css";

// Hardhat's well-known account #1. The local node holds its key and signs for
// it, so the whole join flow is clickable locally without a browser wallet.
// Never used on a real network.
const LOCAL_DEV_ACCOUNT = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as const;

const localDevWallet = (): Wallet => ({
  id: "local-dev",
  name: "Local dev wallet",
  iconBackground: "#1B5CFF",
  iconUrl:
    "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 28 28'><rect width='28' height='28' rx='6' fill='%231B5CFF'/><text x='14' y='19' font-size='13' text-anchor='middle' fill='white' font-family='sans-serif'>HH</text></svg>",
  createConnector: (walletDetails) =>
    createConnector((config) => ({
      ...mock({ accounts: [LOCAL_DEV_ACCOUNT], features: { reconnect: true } })(config),
      ...walletDetails,
    })),
});

const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "demo";

const connectors = connectorsForWallets(
  [
    {
      groupName: IS_LOCAL ? "Local development" : "Recommended",
      wallets: IS_LOCAL
        ? [localDevWallet, injectedWallet, metaMaskWallet]
        : [injectedWallet, metaMaskWallet, coinbaseWallet, rainbowWallet, walletConnectWallet],
    },
  ],
  { appName: "Technodemocracy", projectId }
);

const config = createConfig({
  chains: [ACTIVE_CHAIN],
  connectors,
  transports: { [ACTIVE_CHAIN.id]: http() },
  ssr: true,
});

const queryClient = new QueryClient();

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider
          initialChain={ACTIVE_CHAIN}
          theme={darkTheme({
            accentColor: "#1B5CFF",
            accentColorForeground: "#ffffff",
            borderRadius: "medium",
          })}
        >
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
