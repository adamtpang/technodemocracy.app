"use client";

import { useCallback } from "react";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useReadContracts,
  useWriteContract,
} from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import type { Abi, TransactionReceipt } from "viem";
import {
  franchiseAbi,
  iVotedNFTAbi,
  membershipNFTAbi,
  mockUSDCAbi,
  partyRegistryAbi,
  votingAbi,
} from "@/lib/chain/abis";
import { ACTIVE_CHAIN, DEPLOYMENT, SLATE_TAG } from "@/lib/chain/config";

const D = DEPLOYMENT?.contracts;
const DEPLOYED = !!D;

type LooseCall = { address: `0x${string}`; abi: Abi; functionName: string; args?: readonly unknown[] };
type CallResult = { status: "success" | "failure"; result?: unknown; error?: Error };

/**
 * useReadContracts with dynamic-length call lists. wagmi's tuple inference
 * cannot follow arrays built at runtime, so results are read as unknown and
 * narrowed at each call site.
 */
export function useMulticall(opts: { contracts: readonly LooseCall[]; query?: { enabled?: boolean } }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = useReadContracts(opts as any);
  return r as unknown as { data?: CallResult[]; isLoading: boolean; error: Error | null };
}

export type SendParams = {
  address: `0x${string}`;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
  value?: bigint;
  chainId?: number;
};

export interface OnchainParty {
  id: number;
  name: string;
  description: string;
  metadataCID: string;
  founder: `0x${string}`;
  president: `0x${string}`;
  foundedAt: Date;
  active: boolean;
  memberCount: number;
  franchise: {
    registered: boolean;
    duesUSDC: bigint;
    slashingMaxUSDC: bigint;
    delegatedVoteBps: number;
    requiredScopesMask: bigint;
    optionalScopesMask: bigint;
  };
}

type PartyStruct = {
  name: string;
  description: string;
  metadataCID: string;
  founder: `0x${string}`;
  president: `0x${string}`;
  foundedAt: bigint;
  active: boolean;
};
type FranchiseTuple = readonly [bigint, bigint, number, bigint, bigint, bigint, boolean, `0x${string}`];

function partyReads(id: number) {
  const pid = BigInt(id);
  return [
    { address: D!.partyRegistry, abi: partyRegistryAbi, functionName: "getParty", args: [pid] },
    { address: D!.membershipNFT, abi: membershipNFTAbi, functionName: "partyMemberCount", args: [pid] },
    { address: D!.franchise, abi: franchiseAbi, functionName: "partyFranchise", args: [pid] },
  ] as const;
}

function toOnchainParty(id: number, results: readonly { result?: unknown; status: string }[]): OnchainParty | null {
  const [p, count, f] = results;
  if (p?.status !== "success" || count?.status !== "success" || f?.status !== "success") return null;
  const party = p.result as PartyStruct;
  const fr = f.result as FranchiseTuple;
  return {
    id,
    name: party.name,
    description: party.description,
    metadataCID: party.metadataCID,
    founder: party.founder,
    president: party.president,
    foundedAt: new Date(Number(party.foundedAt) * 1000),
    active: party.active,
    memberCount: Number(count.result as bigint),
    franchise: {
      duesUSDC: fr[0],
      slashingMaxUSDC: fr[1],
      delegatedVoteBps: Number(fr[2]),
      requiredScopesMask: fr[4],
      optionalScopesMask: fr[5],
      registered: fr[6],
    },
  };
}

/** Every party founded onchain (id 0 is the registry's empty sentinel). */
export function useOnchainParties() {
  const count = useReadContract({
    address: D?.partyRegistry,
    abi: partyRegistryAbi,
    functionName: "partyCount",
    query: { enabled: DEPLOYED },
  });
  const n = Number(count.data ?? 0n);
  const ids = Array.from({ length: Math.max(0, n - 1) }, (_, i) => i + 1);
  const reads = useMulticall({
    contracts: DEPLOYED ? ids.flatMap(partyReads) : [],
    query: { enabled: DEPLOYED && ids.length > 0 },
  });

  const parties: OnchainParty[] = [];
  if (reads.data) {
    ids.forEach((id, i) => {
      const p = toOnchainParty(id, reads.data!.slice(i * 3, i * 3 + 3));
      if (p && p.active) parties.push(p);
    });
  }
  return {
    deployed: DEPLOYED,
    parties,
    isLoading: DEPLOYED && (count.isLoading || reads.isLoading),
    error: count.error ?? reads.error,
  };
}

/** One party plus the connected wallet's standing in it. */
export function useOnchainParty(partyId: number) {
  const { address } = useAccount();
  const valid = DEPLOYED && Number.isInteger(partyId) && partyId > 0;

  const base = useMulticall({
    contracts: valid ? partyReads(partyId) : [],
    query: { enabled: valid },
  });
  const party = base.data ? toOnchainParty(partyId, base.data) : null;

  // The founding slate is the party's proposal tagged "slate".
  const proposalCount = useReadContract({
    address: D?.voting,
    abi: votingAbi,
    functionName: "proposalCount",
    query: { enabled: valid },
  });
  const pc = Number(proposalCount.data ?? 0n);
  const proposals = useMulticall({
    contracts: valid
      ? Array.from({ length: Math.max(0, pc - 1) }, (_, i) => ({
          address: D!.voting,
          abi: votingAbi,
          functionName: "proposals",
          args: [BigInt(i + 1)],
        } as const))
      : [],
    query: { enabled: valid && pc > 1 },
  });
  let slateProposalId: bigint | null = null;
  let slateYes = 0n;
  proposals.data?.forEach((r, i) => {
    if (slateProposalId !== null || r.status !== "success") return;
    const t = r.result as readonly [bigint, string, string, string, bigint, bigint, bigint, bigint, boolean];
    if (Number(t[0]) === partyId && t[2] === SLATE_TAG) {
      slateProposalId = BigInt(i + 1);
      slateYes = t[6];
    }
  });

  const me = useMulticall({
    contracts:
      valid && address
        ? [
            { address: D!.membershipNFT, abi: membershipNFTAbi, functionName: "isMember", args: [BigInt(partyId), address] },
            { address: D!.franchise, abi: franchiseAbi, functionName: "memberGrants", args: [BigInt(partyId), address] },
            { address: D!.usdc, abi: mockUSDCAbi, functionName: "balanceOf", args: [address] },
            { address: D!.usdc, abi: mockUSDCAbi, functionName: "allowance", args: [address, D!.franchise] },
            ...(slateProposalId !== null
              ? [{ address: D!.voting, abi: votingAbi, functionName: "weightCast", args: [slateProposalId, address] } as const]
              : []),
          ]
        : [],
    query: { enabled: valid && !!address },
  });

  const md = me.data;
  const grant = md?.[1]?.status === "success" ? (md[1].result as readonly [boolean, bigint, bigint, bigint, bigint, bigint]) : null;
  return {
    deployed: DEPLOYED,
    party,
    isLoading: valid && base.isLoading,
    slateProposalId: slateProposalId as bigint | null,
    slateVotes: Number(slateYes / 10000n),
    me: address
      ? {
          address,
          isMember: md?.[0]?.status === "success" ? Boolean(md[0].result) : false,
          grantedScopesMask: grant?.[5] ?? 0n,
          usdcBalance: md?.[2]?.status === "success" ? (md[2].result as bigint) : 0n,
          allowance: md?.[3]?.status === "success" ? (md[3].result as bigint) : 0n,
          votedSlate: md?.[4]?.status === "success" ? (md[4].result as bigint) > 0n : false,
        }
      : null,
  };
}

export interface OnchainReceipt {
  tokenId: bigint;
  partyId: number;
  proposalId: bigint;
  support: boolean;
  votedAt: Date;
  image: string | null;
}

/** The connected wallet's soulbound I Voted receipts, with their onchain SVGs. */
export function useMyReceipts() {
  const { address } = useAccount();
  const enabled = DEPLOYED && !!address;
  const ids = useReadContract({
    address: D?.ivotedNFT,
    abi: iVotedNFTAbi,
    functionName: "getReceipts",
    args: address ? [address] : undefined,
    query: { enabled },
  });
  const tokenIds = (ids.data ?? []) as readonly bigint[];
  const details = useMulticall({
    contracts: enabled
      ? tokenIds.flatMap((id) => [
          { address: D!.ivotedNFT, abi: iVotedNFTAbi, functionName: "receipts", args: [id] } as const,
          { address: D!.ivotedNFT, abi: iVotedNFTAbi, functionName: "tokenURI", args: [id] } as const,
        ])
      : [],
    query: { enabled: enabled && tokenIds.length > 0 },
  });

  const receipts: OnchainReceipt[] = [];
  tokenIds.forEach((tokenId, i) => {
    const r = details.data?.[i * 2];
    const u = details.data?.[i * 2 + 1];
    if (r?.status !== "success") return;
    const t = r.result as readonly [bigint, bigint, boolean, bigint, `0x${string}`];
    receipts.push({
      tokenId,
      partyId: Number(t[0]),
      proposalId: t[1],
      support: t[2],
      votedAt: new Date(Number(t[3]) * 1000),
      image: u?.status === "success" ? decodeTokenImage(u.result as string) : null,
    });
  });
  return { deployed: DEPLOYED, receipts, isLoading: enabled && (ids.isLoading || details.isLoading) };
}

export function decodeTokenImage(tokenURI: string): string | null {
  try {
    const b64 = tokenURI.split(",")[1];
    const json = JSON.parse(atob(b64));
    return typeof json.image === "string" ? json.image : null;
  } catch {
    return null;
  }
}

/**
 * Sends a contract write and waits for it to be mined. Refreshes every chain
 * read afterwards so counts and membership update in place.
 */
export function useSendTx() {
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient({ chainId: ACTIVE_CHAIN.id });
  const queryClient = useQueryClient();
  return useCallback(
    async (params: SendParams): Promise<{ hash: `0x${string}`; receipt: TransactionReceipt }> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const hash = await writeContractAsync(params as any);
      const receipt = await client!.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("Transaction reverted onchain.");
      await queryClient.invalidateQueries();
      return { hash, receipt };
    },
    [writeContractAsync, client, queryClient]
  );
}

export function txErrorMessage(e: unknown): string {
  const err = e as { shortMessage?: string; message?: string };
  const msg = err?.shortMessage ?? err?.message ?? "Transaction failed.";
  if (/user rejected|denied/i.test(msg)) return "You rejected the request in your wallet.";
  return msg.split("\n")[0];
}

export { D as CONTRACTS };
