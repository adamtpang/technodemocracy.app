// End-to-end check of the exact transaction sequence the web app's join flow
// sends, run by a fresh wallet against a live deployment:
//   faucet USDC -> approve dues -> grantFranchise(scopes) -> castVote(slate)
// then reads back membership, the I Voted receipt, and its onchain SVG.
//
//   pnpm node            (terminal 1)
//   pnpm deploy:local    (terminal 2)
//   pnpm e2e:local
import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

const bit = (i: number) => 1n << BigInt(i);

async function main() {
  const file = path.join(__dirname, "..", "deployed-addresses.json");
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  const c = d.contracts;
  const PARTY_ID = 1n; // Don't Die Party
  const slateProposal = BigInt(d.slateProposals[PARTY_ID.toString()]);

  // A brand-new wallet each run, funded with gas by the deployer, so the
  // script is rerunnable and proves a stranger can join.
  const [funder] = await ethers.getSigners();
  const voter = ethers.Wallet.createRandom().connect(ethers.provider);
  await (await funder.sendTransaction({ to: voter.address, value: ethers.parseEther("0.01") })).wait();
  console.log(`network=${network.name} voter=${voter.address}`);

  const usdc = await ethers.getContractAt("MockUSDC", c.usdc, voter);
  const registry = await ethers.getContractAt("PartyRegistry", c.partyRegistry, voter);
  const franchise = await ethers.getContractAt("Franchise", c.franchise, voter);
  const membership = await ethers.getContractAt("MembershipNFT", c.membershipNFT, voter);
  const voting = await ethers.getContractAt("Voting", c.voting, voter);
  const ivoted = await ethers.getContractAt("IVotedNFT", c.ivotedNFT, voter);

  const party = await registry.getParty(PARTY_ID);
  const pf = await franchise.partyFranchise(PARTY_ID);
  const before = await membership.partyMemberCount(PARTY_ID);
  console.log(`party="${party.name}" dues=${pf.duesUSDC} members=${before}`);

  // Step 2 (Fund): faucet + approve exactly the dues.
  await (await usdc.mint(voter.address, 1_000n * 1_000_000n)).wait();
  await (await usdc.approve(c.franchise, pf.duesUSDC)).wait();

  // Step 3 (Franchise): required scopes plus "follow leaders" and "allow slashing".
  const mask = pf.requiredScopesMask | bit(4) | bit(2);
  await (await franchise.grantFranchise(PARTY_ID, mask)).wait();

  // Vote for the slate, which mints the soulbound I Voted receipt.
  const rcpt = await (await voting.castVote(slateProposal, true)).wait();
  const ev = rcpt!.logs
    .map((l) => { try { return voting.interface.parseLog(l); } catch { return null; } })
    .find((e) => e?.name === "VoteCast");
  const tokenId = ev!.args.nftTokenId as bigint;

  const after = await membership.partyMemberCount(PARTY_ID);
  const isMember = await membership.isMember(PARTY_ID, voter.address);
  const receipts = await ivoted.getReceipts(voter.address);
  const uri = await ivoted.tokenURI(tokenId);
  const json = JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString());
  const [yes, no] = await voting.getResult(slateProposal);

  const checks: [string, boolean][] = [
    ["member count went up by 1", after === before + 1n],
    ["voter is a member", isMember],
    ["dues landed in Franchise", (await usdc.balanceOf(c.franchise)) >= pf.duesUSDC],
    ["slashing scope recorded", await franchise.hasScope(PARTY_ID, voter.address, 2)],
    ["I Voted receipt minted to voter", receipts.map(String).includes(tokenId.toString())],
    ["receipt has onchain SVG image", String(json.image).startsWith("data:image/svg+xml;base64,")],
    ["slate yes weight counted", yes > 0n && no === 0n],
  ];
  for (const [label, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  console.log(`I Voted token #${tokenId}, slate yes=${yes} no=${no}`);
  if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
