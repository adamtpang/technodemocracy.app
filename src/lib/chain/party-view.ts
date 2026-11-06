import type { Party } from "@/lib/mock-data";
import { getPartyById } from "@/lib/mock-data";
import type { OnchainParty } from "@/hooks/use-chain";
import { fromUSDC } from "./config";

const FALLBACK_COLORS = ["#10b981", "#6366f1", "#f59e0b", "#ec4899", "#06b6d4", "#a855f7", "#84cc16", "#ef4444"];

/**
 * The chain is the source of truth for everything binding: who the president
 * is, how many members granted the franchise, and the dues and slashing caps.
 * The offchain presentation layer (color, tagline, ideology vector, cabinet
 * labels) comes from the seeded profile when one exists for that party.
 */
export function toPartyView(chain: OnchainParty): Party {
  const profile = getPartyById(chain.id);
  const matches = profile && profile.name === chain.name;
  const dues = fromUSDC(chain.franchise.duesUSDC);
  const slash = fromUSDC(chain.franchise.slashingMaxUSDC);

  // Parties founded in-app store { tagline, emoji, color } inline as "td:{json}".
  let meta: { tagline?: string; emoji?: string; color?: string } = {};
  if (chain.metadataCID.startsWith("td:")) {
    try {
      meta = JSON.parse(chain.metadataCID.slice(3));
    } catch {
      meta = {};
    }
  }

  const base: Party = matches
    ? profile
    : {
        id: chain.id,
        name: chain.name,
        tagline: meta.tagline || chain.description.split(/[.!?]/)[0] || "A digital party",
        description: chain.description,
        memberCount: 0,
        treasuryBalance: 0,
        president: chain.president,
        cabinet: [],
        franchise: {
          duesUSDC: dues,
          slashingMaxUSDC: slash,
          delegatedVotingWeight: 0,
          followAddresses: [chain.president],
          scopes: [],
        },
        ideologyScores: { longevity: 0.5, decentralization: 0.5, builderCurator: 0.5, socialSolo: 0.5, riskTolerance: 0.5 },
        color: meta.color || FALLBACK_COLORS[chain.id % FALLBACK_COLORS.length],
        emoji: meta.emoji || "\u{1F3DB}\u{FE0F}",
        foundedAt: chain.foundedAt.toISOString(),
        openProposals: true,
        duesUSDC: dues,
      };

  return {
    ...base,
    memberCount: chain.memberCount,
    // Dues are escrowed in the Franchise contract on every grant.
    treasuryBalance: chain.memberCount * dues,
    president: chain.president,
    foundedAt: chain.foundedAt.toISOString(),
    duesUSDC: dues,
    franchise: {
      ...base.franchise,
      duesUSDC: dues,
      slashingMaxUSDC: slash,
      delegatedVotingWeight: chain.franchise.delegatedVoteBps / 10000,
    },
  };
}
