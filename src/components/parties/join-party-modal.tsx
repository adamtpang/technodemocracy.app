"use client";

import { useState } from "react";
import { decodeEventLog } from "viem";
import { useReadContract } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import {
  Dialog, DialogContent, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Switch } from "@/components/ui/switch";
import { IVotedCard } from "./i-voted-card";
import {
  Coins, ArrowRight, Sparkles, Check, UserPlus, Loader2, ExternalLink, AlertTriangle,
} from "lucide-react";
import type { Party } from "@/lib/mock-data";
import { getPartySocial } from "@/lib/mock-data";
import { shortenAddress } from "@/lib/utils";
import { franchiseAbi, iVotedNFTAbi, mockUSDCAbi, votingAbi } from "@/lib/chain/abis";
import {
  ACTIVE_CHAIN, HAS_TEST_FAUCET, Scope, explorerTokenUrl, explorerTxUrl, fromUSDC, scopeBit, toUSDC,
} from "@/lib/chain/config";
import {
  CONTRACTS, decodeTokenImage, txErrorMessage, useOnchainParty, useSendTx,
} from "@/hooks/use-chain";

interface JoinPartyModalProps {
  party: Party;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Step = "follow" | "fund" | "franchise" | "complete";

interface JoinResult {
  grantHash?: `0x${string}`;
  voteHash?: `0x${string}`;
  tokenId?: bigint;
}

export function JoinPartyModal({ party, open, onOpenChange }: JoinPartyModalProps) {
  const social = getPartySocial(party.id);
  const slate = social?.slate ?? [
    { address: party.president, name: "President", handle: shortenAddress(party.president), role: "President" as const },
    ...party.cabinet.slice(0, 2).map((c) => ({
      address: c.address,
      name: c.role,
      handle: c.role.toLowerCase().replace(/\s/g, ""),
      role: "Cabinet" as const,
    })),
  ];

  const chain = useOnchainParty(party.id);
  const send = useSendTx();
  const me = chain.me;
  const dues = chain.party?.franchise.duesUSDC ?? 0n;

  const [step, setStep] = useState<Step>("follow");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<JoinResult>({});

  // The four canonical franchise toggles from Balaji's mockup.
  const [voteSlate, setVoteSlate] = useState(true);
  const [followNorms, setFollowNorms] = useState(true);
  const [allowSlash, setAllowSlash] = useState(false);
  const [nameResolver, setNameResolver] = useState(false);

  const reset = () => {
    setStep("follow");
    setVoteSlate(true);
    setFollowNorms(true);
    setAllowSlash(false);
    setNameResolver(false);
    setBusy(null);
    setError(null);
    setResult({});
  };

  const close = () => {
    onOpenChange(false);
    setTimeout(reset, 300);
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setError(null);
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setError(txErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const faucet = () =>
    run("Minting test USDC", async () => {
      await send({
        address: CONTRACTS!.usdc, abi: mockUSDCAbi, functionName: "mint",
        args: [me!.address, toUSDC(1000)], chainId: ACTIVE_CHAIN.id,
      });
    });

  const approve = () =>
    run("Approving dues", async () => {
      await send({
        address: CONTRACTS!.usdc, abi: mockUSDCAbi, functionName: "approve",
        args: [CONTRACTS!.franchise, dues], chainId: ACTIVE_CHAIN.id,
      });
      setStep("franchise");
    });

  const castSlateVote = async (): Promise<Pick<JoinResult, "voteHash" | "tokenId">> => {
    if (chain.slateProposalId === null) return {};
    const { hash, receipt } = await send({
      address: CONTRACTS!.voting, abi: votingAbi, functionName: "castVote",
      args: [chain.slateProposalId, true], chainId: ACTIVE_CHAIN.id,
    });
    let tokenId: bigint | undefined;
    for (const log of receipt.logs) {
      try {
        const ev = decodeEventLog({ abi: votingAbi, data: log.data, topics: log.topics });
        if (ev.eventName === "VoteCast") tokenId = ev.args.nftTokenId;
      } catch {
        // Not a Voting event (Transfer, ReceiptMinted, ...).
      }
    }
    return { voteHash: hash, tokenId };
  };

  const grantAndVote = () =>
    run("Granting franchise", async () => {
      let mask = scopeBit(Scope.FollowAccount);
      if (voteSlate) mask |= scopeBit(Scope.VotePresident);
      if (followNorms) mask |= scopeBit(Scope.AnnualDues) | scopeBit(Scope.NormCommit);
      if (allowSlash) mask |= scopeBit(Scope.Slashing);
      if (nameResolver) mask |= scopeBit(Scope.DisputeResolverAssign);

      const { hash: grantHash } = await send({
        address: CONTRACTS!.franchise, abi: franchiseAbi, functionName: "grantFranchise",
        args: [BigInt(party.id), mask], chainId: ACTIVE_CHAIN.id,
      });
      setResult({ grantHash });
      setBusy("Voting for the slate");
      const vote = await castSlateVote();
      setResult({ grantHash, ...vote });
      setStep("complete");
    });

  // Joined earlier but the slate vote never landed: finish just that part.
  const voteOnly = () =>
    run("Voting for the slate", async () => {
      const vote = await castSlateVote();
      setResult(vote);
      setStep("complete");
    });

  const slateNamesShort = slate
    .slice(0, 3)
    .map((m) => m.name.split(" ")[0])
    .join(", ")
    .replace(/, ([^,]*)$/, ", and $1");

  const slateRoles = slate
    .slice(0, 3)
    .map((m) => m.role)
    .join(", ")
    .replace(/, ([^,]*)$/, ", and $1");

  const needsFunds = !!me && me.usdcBalance < dues;
  const alreadyApproved = !!me && dues > 0n && me.allowance >= dues;
  const halfJoined = !!me?.isMember && !me.votedSlate && chain.slateProposalId !== null && step !== "complete";
  const fullyJoined = !!me?.isMember && (me.votedSlate || chain.slateProposalId === null) && step !== "complete";

  let gate: React.ReactNode = null;
  if (!chain.deployed) {
    gate = (
      <Notice>
        The party contracts are not deployed on {ACTIVE_CHAIN.name} yet, so joining is
        switched off rather than faked.
      </Notice>
    );
  } else if (!me) {
    gate = (
      <div className="space-y-3 text-center">
        <p className="text-sm text-muted-foreground">
          Joining is a signed, onchain grant from your wallet. Connect one to continue.
        </p>
        <div className="flex justify-center">
          <ConnectButton showBalance={false} />
        </div>
      </div>
    );
  } else if (chain.isLoading || !chain.party) {
    gate = (
      <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Reading the party from {ACTIVE_CHAIN.name}
      </div>
    );
  } else if (fullyJoined) {
    gate = (
      <div className="space-y-3 text-center">
        <Check className="h-8 w-8 mx-auto" style={{ color: party.color }} />
        <p className="text-sm">
          This wallet already granted the franchise to {party.name}. Your I Voted receipt
          is on your profile.
        </p>
        <Button onClick={close} className="w-full">Back to the party</Button>
      </div>
    );
  } else if (halfJoined) {
    gate = (
      <div className="space-y-3 text-center">
        <p className="text-sm">
          You granted the franchise, but your vote for the slate has not been cast yet.
        </p>
        <Button className="w-full gap-2" disabled={!!busy} onClick={voteOnly} style={{ backgroundColor: party.color }}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Vote for the slate and mint &quot;I Voted&quot;
        </Button>
        {error && <ErrorLine message={error} />}
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(o) : close())}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        {step === "complete" ? (
          <CompleteScreen
            party={party}
            result={result}
            slate={slate.slice(0, 3).map((s) => s.address)}
            onClose={close}
          />
        ) : (
          <div className="p-6">
            {/* Slate avatars */}
            <div className="flex justify-center -space-x-2 mb-4">
              {slate.slice(0, 4).map((m, i) => (
                <div
                  key={m.address + i}
                  className="rounded-full border-2 border-background overflow-hidden bg-white"
                  style={{ zIndex: 10 - i, width: 48, height: 48 }}
                >
                  <Avatar className="h-full w-full">
                    <AvatarFallback
                      className="text-xs font-bold"
                      style={{ backgroundColor: party.color + "25", color: party.color }}
                    >
                      {initials(m.name)}
                    </AvatarFallback>
                  </Avatar>
                </div>
              ))}
            </div>

            <DialogTitle className="text-2xl font-bold text-center">
              Vote for the Slate
            </DialogTitle>
            <DialogDescription className="text-center mb-6 text-sm">
              Exercise your digital franchise to vote for{" "}
              <span className="text-foreground font-medium">{slateNamesShort}</span> as{" "}
              {party.name} leaders.
            </DialogDescription>

            {gate ?? (
              <>
                {/* Step indicator */}
                <div className="flex items-center justify-between text-xs mb-6 border-b pb-3">
                  <StepIndicator num={1} label="Follow" active={step === "follow"} done={step !== "follow"} color={party.color} />
                  <StepIndicator num={2} label="Fund" active={step === "fund"} done={step === "franchise"} color={party.color} />
                  <StepIndicator num={3} label="Franchise" active={step === "franchise"} done={false} color={party.color} />
                </div>

                {step === "follow" && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-sm font-semibold mb-3">
                      <UserPlus className="h-4 w-4" />
                      Follow the Slate
                    </div>
                    <div className="space-y-2">
                      {slate.slice(0, 3).map((m, i) => (
                        <div key={m.address + i} className="flex items-center justify-between rounded-lg border p-3">
                          <div className="flex items-center gap-3">
                            <Avatar className="h-9 w-9">
                              <AvatarFallback
                                className="text-xs font-bold"
                                style={{ backgroundColor: party.color + "25", color: party.color }}
                              >
                                {initials(m.name)}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <div className="text-sm font-medium">{m.name}</div>
                              <div className="text-xs text-muted-foreground">@{m.handle} · {m.role}</div>
                            </div>
                          </div>
                          <span className="text-xs font-mono text-muted-foreground">{shortenAddress(m.address)}</span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Following is recorded as the &quot;follow party leaders&quot; scope in your franchise grant.
                    </p>
                    <Button className="w-full gap-2" onClick={() => setStep("fund")} style={{ backgroundColor: party.color }}>
                      Follow Slate & Continue <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
                )}

                {step === "fund" && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-sm font-semibold mb-3">
                      <Coins className="h-4 w-4" />
                      Fund the Party
                    </div>
                    <div className="rounded-lg border p-6 text-center">
                      <p className="text-xs text-muted-foreground mb-3">
                        Annual party dues. Capital and time commitment is what
                        distinguishes a real party from a mailing list.
                      </p>
                      <div className="text-5xl font-bold" style={{ color: party.color }}>
                        ${fromUSDC(dues).toLocaleString()}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        USDC, escrowed onchain on join, debited annually
                      </div>
                      <div className="text-xs text-muted-foreground mt-3">
                        Your balance: {fromUSDC(me!.usdcBalance).toLocaleString()} USDC
                      </div>
                    </div>

                    {needsFunds && HAS_TEST_FAUCET && (
                      <Button variant="outline" className="w-full gap-2" disabled={!!busy} onClick={faucet}>
                        {busy === "Minting test USDC" && <Loader2 className="h-4 w-4 animate-spin" />}
                        Get 1,000 test USDC ({ACTIVE_CHAIN.name})
                      </Button>
                    )}

                    {alreadyApproved ? (
                      <Button className="w-full gap-2" onClick={() => setStep("franchise")} style={{ backgroundColor: party.color }}>
                        Dues approved, continue <ArrowRight className="h-4 w-4" />
                      </Button>
                    ) : (
                      <Button
                        className="w-full gap-2"
                        disabled={!!busy || needsFunds}
                        onClick={approve}
                        style={{ backgroundColor: party.color }}
                      >
                        {busy === "Approving dues" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        Approve ${fromUSDC(dues).toLocaleString()} USDC <ArrowRight className="h-4 w-4" />
                      </Button>
                    )}
                    {error && <ErrorLine message={error} />}
                    <button
                      onClick={() => setStep("follow")}
                      className="text-xs text-muted-foreground hover:text-foreground mx-auto block"
                    >
                      ← Back
                    </button>
                  </div>
                )}

                {step === "franchise" && (
                  <div className="space-y-4">
                    <div className="space-y-4">
                      <FranchiseToggle
                        checked={voteSlate}
                        onChange={setVoteSlate}
                        activeColor={party.color}
                        label={<>Vote for <strong>{slateNamesShort}</strong> as {slateRoles} of {party.name}</>}
                      />
                      <FranchiseToggle
                        checked={followNorms}
                        onChange={setFollowNorms}
                        activeColor={party.color}
                        label={<>Commit to follow norms and pay annual dues (${fromUSDC(dues).toLocaleString()}) for party membership</>}
                      />
                      <FranchiseToggle
                        checked={allowSlash}
                        onChange={setAllowSlash}
                        activeColor={party.color}
                        label={
                          <>
                            Allow party leaders to slash ${fromUSDC(chain.party!.franchise.slashingMaxUSDC).toLocaleString()} in
                            staked funds if I violate community norms, after giving two warnings
                          </>
                        }
                      />
                      <FranchiseToggle
                        checked={nameResolver}
                        onChange={setNameResolver}
                        activeColor={party.color}
                        label={
                          <>
                            Name the President to be dispute resolver on all matters of governance
                            within the party&apos;s digital and physical properties.
                          </>
                        }
                      />
                    </div>

                    <Button
                      className="w-full gap-2 mt-4"
                      onClick={grantAndVote}
                      disabled={!voteSlate || !followNorms || !!busy}
                      style={{ backgroundColor: party.color }}
                    >
                      {busy ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" /> {busy}: confirm in wallet
                        </>
                      ) : (
                        <>
                          Grant Franchise & Mint &quot;I Voted&quot; <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </Button>
                    <p className="text-[11px] text-muted-foreground text-center">
                      Two signatures: the franchise grant, then your vote for the slate.
                      The first two toggles are required by this party&apos;s franchise.
                    </p>
                    {error && <ErrorLine message={error} />}
                    <button
                      onClick={() => setStep("fund")}
                      className="text-xs text-muted-foreground hover:text-foreground mx-auto block"
                    >
                      ← Back
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function initials(name: string) {
  return name.split(" ").map((s) => s[0]).join("").slice(0, 2).toUpperCase();
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm flex gap-2">
      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
      <div>{children}</div>
    </div>
  );
}

function ErrorLine({ message }: { message: string }) {
  return <p className="text-xs text-red-500 text-center break-words">{message}</p>;
}

function StepIndicator({
  num, label, active, done, color,
}: {
  num: number;
  label: string;
  active: boolean;
  done: boolean;
  color: string;
}) {
  return (
    <div className={`flex items-center gap-1.5 ${active ? "" : done ? "opacity-60" : "opacity-40"}`}>
      <div
        className={`h-5 w-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
          done ? "bg-foreground text-background" : "border"
        }`}
        style={active ? { borderColor: color, color: color, borderWidth: 2 } : undefined}
      >
        {done ? <Check className="h-3 w-3" /> : num}
      </div>
      <span className="font-medium">{label}</span>
    </div>
  );
}

function FranchiseToggle({
  checked,
  onChange,
  label,
  activeColor,
}: {
  checked: boolean;
  onChange: (b: boolean) => void;
  label: React.ReactNode;
  activeColor: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <p className="text-sm flex-1 text-foreground/90 leading-relaxed">{label}</p>
      <div className="shrink-0 mt-0.5">
        <Switch checked={checked} onCheckedChange={onChange} activeColor={activeColor} />
      </div>
    </div>
  );
}

function TxLink({ label, hash }: { label: string; hash?: `0x${string}` }) {
  if (!hash) return null;
  const url = explorerTxUrl(hash);
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-muted-foreground">{label}</span>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" className="font-mono inline-flex items-center gap-1 hover:underline">
          {shortenAddress(hash)} <ExternalLink className="h-3 w-3" />
        </a>
      ) : (
        <span className="font-mono">{shortenAddress(hash)}</span>
      )}
    </div>
  );
}

function CompleteScreen({
  party, result, slate, onClose,
}: {
  party: Party;
  result: JoinResult;
  slate: string[];
  onClose: () => void;
}) {
  const uri = useReadContract({
    address: CONTRACTS?.ivotedNFT,
    abi: iVotedNFTAbi,
    functionName: "tokenURI",
    args: result.tokenId !== undefined ? [result.tokenId] : undefined,
    query: { enabled: result.tokenId !== undefined },
  });
  const image = uri.data ? decodeTokenImage(uri.data as string) : null;
  const tokenUrl =
    result.tokenId !== undefined && CONTRACTS ? explorerTokenUrl(CONTRACTS.ivotedNFT, result.tokenId) : null;

  return (
    <div className="p-6 text-center space-y-4">
      <div className="flex justify-center mb-3">
        <Sparkles className="h-8 w-8" style={{ color: party.color }} />
      </div>
      <DialogTitle className="text-xl font-bold">Welcome to {party.name}</DialogTitle>
      <DialogDescription className="text-sm">
        {result.tokenId !== undefined
          ? <>Your franchise is registered onchain and soulbound &quot;I Voted&quot; NFT #{result.tokenId.toString()} is in your wallet.</>
          : <>Your franchise is registered onchain.</>}
      </DialogDescription>
      <div className="flex justify-center py-2">
        {result.tokenId !== undefined && (
          <IVotedCard party={party} tokenId={Number(result.tokenId)} slate={slate} txHash={result.voteHash} size="sm" />
        )}
      </div>
      {image && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Show the onchain SVG stored in the NFT</summary>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt={`I Voted #${result.tokenId}`} className="mx-auto mt-2 w-48 rounded-lg" />
        </details>
      )}
      <div className="rounded-lg border p-3 space-y-1.5 text-left">
        <TxLink label="Franchise grant" hash={result.grantHash} />
        <TxLink label="Slate vote" hash={result.voteHash} />
        {tokenUrl && (
          <a href={tokenUrl} target="_blank" rel="noreferrer" className="text-xs inline-flex items-center gap-1 hover:underline">
            View NFT on {ACTIVE_CHAIN.blockExplorers?.default.name} <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
      <Button onClick={onClose} className="w-full">Enter the Party</Button>
    </div>
  );
}
