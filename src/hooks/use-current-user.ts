"use client";

import { useCallback, useMemo } from "react";
import { useAccount } from "wagmi";
import {
  DEMO_USER_ADDRESS,
  getPartyById,
  getUserGrants,
  getNFTsByAddress,
  type Party,
  type UserGrant,
  type IVotedNFT,
} from "@/lib/mock-data";
import { franchiseAbi } from "@/lib/chain/abis";
import { Scope, fromUSDC } from "@/lib/chain/config";
import { toPartyView } from "@/lib/chain/party-view";
import { CONTRACTS, useMulticall, useMyReceipts, useOnchainParties } from "./use-chain";

export interface CurrentUser {
  address: string;
  isConnected: boolean;
  isDemo: boolean;
  /** True when grants and nfts below are read from the chain. */
  isOnchain: boolean;
  grants: UserGrant[];
  nfts: IVotedNFT[];
  /** Resolve a party id to its view (onchain when deployed, demo otherwise). */
  partyById: (id: number) => Party | undefined;
}

const SCOPE_LABELS: Record<number, string> = {
  [Scope.VotePresident]: "Vote for the founding slate",
  [Scope.AnnualDues]: "Pay annual dues",
  [Scope.Slashing]: "Allow bounded slashing for norm violations",
  [Scope.DelegatedVote]: "Delegate voting weight to the president",
  [Scope.FollowAccount]: "Follow party leaders",
  [Scope.NormCommit]: "Commit to party norms",
  [Scope.DisputeResolverAssign]: "Name the president dispute resolver",
  [Scope.AttendanceCommit]: "Commit to attend events",
};

export function useCurrentUser(): CurrentUser {
  const { address, isConnected } = useAccount();
  const chainParties = useOnchainParties();
  const { receipts } = useMyReceipts();
  const onchain = chainParties.deployed && !!address;

  const views = useMemo(() => {
    const m = new Map<number, Party>();
    chainParties.parties.forEach((p) => m.set(p.id, toPartyView(p)));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainParties.parties.map((p) => `${p.id}:${p.memberCount}:${p.president}`).join(",")]);

  const grantReads = useMulticall({
    contracts:
      onchain && CONTRACTS
        ? chainParties.parties.map((p) => ({
            address: CONTRACTS!.franchise,
            abi: franchiseAbi,
            functionName: "memberGrants",
            args: [BigInt(p.id), address!],
          } as const))
        : [],
    query: { enabled: onchain && chainParties.parties.length > 0 },
  });

  const partyById = useCallback(
    (id: number) => (chainParties.deployed ? views.get(id) : getPartyById(id)),
    [chainParties.deployed, views]
  );

  if (!onchain) {
    const effective = (address ?? DEMO_USER_ADDRESS) as string;
    return {
      address: effective,
      isConnected: !!isConnected,
      isDemo: !isConnected,
      isOnchain: false,
      grants: chainParties.deployed ? [] : getUserGrants(effective),
      nfts: chainParties.deployed ? [] : getNFTsByAddress(effective),
      partyById,
    };
  }

  const grants: UserGrant[] = [];
  chainParties.parties.forEach((p, i) => {
    const r = grantReads.data?.[i];
    if (r?.status !== "success") return;
    const [active, grantedAt, , totalSlashed, , mask] = r.result as readonly [boolean, bigint, bigint, bigint, bigint, bigint];
    if (!active) return;
    grants.push({
      partyId: p.id,
      joinedAt: new Date(Number(grantedAt) * 1000).toISOString(),
      scopesGranted: Object.entries(SCOPE_LABELS)
        .filter(([bit]) => (mask & (1n << BigInt(bit))) !== 0n)
        .map(([, label]) => label),
      duesPaid: (mask & (1n << BigInt(Scope.AnnualDues))) !== 0n ? fromUSDC(p.franchise.duesUSDC) : 0,
      totalSlashed: fromUSDC(totalSlashed),
      cabinetRole: p.president.toLowerCase() === address!.toLowerCase() ? "President" : undefined,
    });
  });

  const nfts: IVotedNFT[] = receipts.map((r) => {
    const party = views.get(r.partyId);
    return {
      tokenId: Number(r.tokenId),
      proposalId: Number(r.proposalId),
      proposalTitle: "Ratify the founding slate",
      partyId: r.partyId,
      partyName: party?.name ?? `Party #${r.partyId}`,
      partyEmoji: party?.emoji ?? "",
      partyColor: party?.color ?? "#10b981",
      support: r.support,
      txHash: "",
      votedAt: r.votedAt.toISOString(),
    };
  });

  return {
    address: address!,
    isConnected: true,
    isDemo: false,
    isOnchain: true,
    grants,
    nfts,
    partyById,
  };
}

export function useIsMember(partyId: number): boolean {
  const { grants } = useCurrentUser();
  return grants.some((g) => g.partyId === partyId);
}
