import { base, baseSepolia, hardhat, type Chain } from "viem/chains";
import deployments from "./deployments.json";

/**
 * Which chain the app talks to. Set NEXT_PUBLIC_CHAIN to one of:
 *   "local"       Hardhat node at 127.0.0.1:8545 (pnpm --dir contracts node)
 *   "baseSepolia" Base Sepolia testnet (default)
 *   "base"        Base mainnet
 */
const CHAINS: Record<string, Chain> = {
  local: hardhat,
  baseSepolia,
  base,
};

export const ACTIVE_CHAIN: Chain =
  CHAINS[process.env.NEXT_PUBLIC_CHAIN ?? "baseSepolia"] ?? baseSepolia;

export const IS_LOCAL = ACTIVE_CHAIN.id === hardhat.id;
/** MockUSDC (with a public mint faucet) is deployed everywhere except Base mainnet. */
export const HAS_TEST_FAUCET = ACTIVE_CHAIN.id !== base.id;

export interface Deployment {
  network: string;
  chainId: string;
  deployer: `0x${string}`;
  contracts: {
    usdc: `0x${string}`;
    partyRegistry: `0x${string}`;
    normsRegistry: `0x${string}`;
    membershipNFT: `0x${string}`;
    franchise: `0x${string}`;
    cabinet: `0x${string}`;
    disputeResolver: `0x${string}`;
    ivotedNFT: `0x${string}`;
    voting: `0x${string}`;
    election: `0x${string}`;
    treasury: `0x${string}`;
    census: `0x${string}`;
    accessGate: `0x${string}`;
  };
  deployedAt: string;
}

export const DEPLOYMENT: Deployment | null =
  ((deployments as Record<string, Deployment>)[String(ACTIVE_CHAIN.id)] ?? null);

export function explorerTxUrl(hash: string): string | null {
  const url = ACTIVE_CHAIN.blockExplorers?.default.url;
  return url ? `${url}/tx/${hash}` : null;
}

export function explorerTokenUrl(contract: string, tokenId: bigint | number): string | null {
  const url = ACTIVE_CHAIN.blockExplorers?.default.url;
  return url ? `${url}/token/${contract}?a=${tokenId}` : null;
}

/** Franchise.Scope enum, bit positions in the granted scopes mask. */
export const Scope = {
  VotePresident: 0,
  AnnualDues: 1,
  Slashing: 2,
  DelegatedVote: 3,
  FollowAccount: 4,
  NormCommit: 5,
  DisputeResolverAssign: 6,
  AttendanceCommit: 7,
} as const;

export const scopeBit = (s: number) => 1n << BigInt(s);

/** The founding slate proposal is tagged with this descriptionCID. */
export const SLATE_TAG = "slate";
export const USDC_DECIMALS = 6;
export const toUSDC = (dollars: number) => BigInt(Math.round(dollars * 1_000_000));
export const fromUSDC = (raw: bigint) => Number(raw) / 1_000_000;
