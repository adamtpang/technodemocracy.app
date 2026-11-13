# Technodemocracy spec

This project implements the idea Balaji Srinivasan laid out in his
"technodemocracy" talk: from magical internet money to magical internet
votes. This file is a summary of that idea in our own words, mapped to the
code. It is not a transcript. Watch the original talk for the source.

## The core idea

Joining a digital party is a binding, limited grant of permissions over
your crypto wallet, the same shape as a wallet approval or an OAuth
consent screen, but given to a party instead of an app.

That one primitive is what separates this from a petition or an upvote.
Both sides are bound: the member commits funds and agrees to norms, and
the party leader can only ever do what the grant allows.

## The join flow

Applying to a party has three steps.

1. **Follow.** Follow the slate: president, vice president, treasurer.
2. **Fund.** Pay party dues. Dues fund events and make membership cost
   something, which a mailing list does not.
3. **Franchise.** Flip a set of toggles to grant scoped permissions:
   - vote for the slate
   - commit to the party norms and annual dues
   - allow leaders to slash a capped stake for norm violations
   - name the president as dispute resolver

The member gets an onchain receipt, an "I Voted" token, that anyone can
verify.

## Properties, and where they live in the code

| Property | Meaning | Contract |
|---|---|---|
| Verifiable vote | Every vote is onchain and countable by anyone | `Voting`, `IVotedNFT` |
| Streaming vote | Support accrues whenever someone joins, with no election day | `Voting`, `Franchise` |
| Social smart contract | The rights of the governed are enumerated before consent | `Franchise`, `NormsRegistry` |
| Provably limited government | Dues and slashing are capped in code | `Franchise`, `DisputeResolver` |
| Universal franchise | Any wallet can join any party | `Franchise`, `MembershipNFT` |
| Universal candidacy | Any wallet can found a party | `PartyRegistry` |
| Digital delegation | Leaders grant typed, auditable, revocable powers | `Cabinet`, `Treasury` |
| 100% democracy | Everyone in a party opted in, and can leave | `Franchise` (revoke) |
| 0.1% democracy | A small group is enough to form a party | `PartyRegistry` |
| Real-world reach | A wallet can gate a door, not only a chat room | `AccessGate`, `Census` |

`Election` handles periodic leadership elections inside a party.

## Why onchain

The talk describes four stages of what a wallet can control: chat
communities, treasuries, physical doors, and eventually machines. As that
list grows, a pledge of partial wallet control to a leader carries real
weight. The first elections of this kind are small, on the order of
electing a dog catcher, and that is the right place to start.

## Scope

This project does not contest any government election. Parties here are
online groups that opt in, set their own norms, and govern their own
shared funds.

## Example parties

The seeded examples follow the ones named in the talk: a longevity party,
a Mars party, an open-source AI party, and a network state party. They
are illustrations. None of the people associated with those ideas are
affiliated with this project.
