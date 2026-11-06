import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

const BASE_MAINNET_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

const SEED_PARTIES = [
  {
    name: "Don't Die Party",
    description:
      "Founded by Bryan Johnson. Optimize the body, defeat aging, refuse death.",
    metadataCID: "ipfs://placeholder-dont-die",
    dues: 100, slash: 100, bps: 0,
  },
  {
    name: "Mars Party",
    description:
      "Make humanity multiplanetary. Members commit time and capital to advancing space technology.",
    metadataCID: "ipfs://placeholder-mars",
    dues: 250, slash: 250, bps: 1000,
  },
  {
    name: "Open-Source AI Party",
    description:
      "Models should be open. Weights should be free. Members fund OSS model training.",
    metadataCID: "ipfs://placeholder-oss-ai",
    dues: 50, slash: 50, bps: 500,
  },
  {
    name: "Network State Party",
    description:
      "Build the cloud-first, land-second nation. Coordinate offline meetups, vote in censorship-resistant elections.",
    metadataCID: "ipfs://placeholder-network-state",
    dues: 75, slash: 75, bps: 1500,
  },
];

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with account:", deployer.address);
  console.log(
    "Balance:",
    ethers.formatEther(await ethers.provider.getBalance(deployer.address)),
    "ETH\n"
  );

  let usdc: string;
  if (network.name === "base") {
    usdc = BASE_MAINNET_USDC;
    console.log("USDC: real on Base mainnet:", usdc);
  } else {
    const Mock = await ethers.getContractFactory("MockUSDC");
    const m = await Mock.deploy();
    await m.waitForDeployment();
    usdc = await m.getAddress();
    console.log("USDC: MockUSDC deployed to", usdc);
  }

  const PR = await ethers.getContractFactory("PartyRegistry");
  const pr = await PR.deploy();
  await pr.waitForDeployment();
  const partyRegistry = await pr.getAddress();
  console.log("PartyRegistry:", partyRegistry);

  const NR = await ethers.getContractFactory("NormsRegistry");
  const nr = await NR.deploy(partyRegistry);
  await nr.waitForDeployment();
  const normsRegistry = await nr.getAddress();
  console.log("NormsRegistry:", normsRegistry);

  const MN = await ethers.getContractFactory("MembershipNFT");
  const mn = await MN.deploy(partyRegistry);
  await mn.waitForDeployment();
  const membershipNFT = await mn.getAddress();
  console.log("MembershipNFT:", membershipNFT);

  const FR = await ethers.getContractFactory("Franchise");
  const fr = await FR.deploy(partyRegistry, membershipNFT, normsRegistry, usdc);
  await fr.waitForDeployment();
  const franchise = await fr.getAddress();
  console.log("Franchise:", franchise);

  await (await mn.setFranchise(franchise)).wait();

  const CB = await ethers.getContractFactory("Cabinet");
  const cb = await CB.deploy(partyRegistry);
  await cb.waitForDeployment();
  const cabinet = await cb.getAddress();
  console.log("Cabinet:", cabinet);

  const DR = await ethers.getContractFactory("DisputeResolver");
  const dr = await DR.deploy(partyRegistry, cabinet, membershipNFT, normsRegistry);
  await dr.waitForDeployment();
  const disputeResolver = await dr.getAddress();
  console.log("DisputeResolver:", disputeResolver);

  await (await fr.setDisputeResolver(disputeResolver)).wait();

  const IV = await ethers.getContractFactory("IVotedNFT");
  const iv = await IV.deploy();
  await iv.waitForDeployment();
  const ivotedNFT = await iv.getAddress();
  console.log("IVotedNFT:", ivotedNFT);

  const VT = await ethers.getContractFactory("Voting");
  const vt = await VT.deploy(partyRegistry, membershipNFT, franchise);
  await vt.waitForDeployment();
  const voting = await vt.getAddress();
  console.log("Voting:", voting);

  await (await vt.setIVotedNFT(ivotedNFT)).wait();
  await (await iv.setMinter(voting)).wait();

  const EL = await ethers.getContractFactory("Election");
  const el = await EL.deploy(partyRegistry, membershipNFT, cabinet);
  await el.waitForDeployment();
  const election = await el.getAddress();
  console.log("Election:", election);

  await (await pr.setElectionContract(election)).wait();

  const TR = await ethers.getContractFactory("Treasury");
  const tr = await TR.deploy(partyRegistry, membershipNFT, cabinet, voting, usdc);
  await tr.waitForDeployment();
  const treasury = await tr.getAddress();
  console.log("Treasury:", treasury);

  await (await vt.setAuthorizedCaller(treasury, true)).wait();

  const CN = await ethers.getContractFactory("Census");
  const cn = await CN.deploy(partyRegistry, membershipNFT, cabinet);
  await cn.waitForDeployment();
  const census = await cn.getAddress();
  console.log("Census:", census);

  const AG = await ethers.getContractFactory("AccessGate");
  const ag = await AG.deploy(partyRegistry, membershipNFT, cabinet, census);
  await ag.waitForDeployment();
  const accessGate = await ag.getAddress();
  console.log("AccessGate:", accessGate);

  console.log("\nSeeding Balaji's example parties...");
  // Scope bits mirror Franchise.Scope. Required: vote for the slate, pay
  // annual dues, commit to norms. Everything else is opt-in on the consent screen.
  const bit = (i: number) => 1n << BigInt(i);
  const REQUIRED = bit(0) | bit(1) | bit(5); // VotePresident, AnnualDues, NormCommit
  const OPTIONAL = bit(2) | bit(3) | bit(4) | bit(6) | bit(7);
  const usdcC = await ethers.getContractAt("MockUSDC", usdc);
  const YEAR = 365 * 24 * 60 * 60;

  const slateProposals: Record<string, string> = {};
  for (const p of SEED_PARTIES) {
    await (await pr.createParty(p.name, p.description, p.metadataCID)).wait();
    const partyId = (await pr.partyCount()) - 1n;
    const dues = BigInt(p.dues) * 1_000_000n;
    await (
      await fr.registerFranchise(partyId, dues, BigInt(p.slash) * 1_000_000n, p.bps, REQUIRED, OPTIONAL)
    ).wait();
    // The founder joins first so a member can open the slate proposal.
    await (await usdcC.approve(franchise, dues)).wait();
    await (await fr.grantFranchise(partyId, REQUIRED | bit(4))).wait();
    await (
      await vt.createProposal(partyId, "Ratify the founding slate", "slate", YEAR)
    ).wait();
    const proposalId = (await vt.proposalCount()) - 1n;
    slateProposals[partyId.toString()] = proposalId.toString();
    console.log(`  Founded: ${p.name} (party ${partyId}, slate proposal ${proposalId})`);
  }

  const addresses = {
    network: network.name,
    chainId: (await ethers.provider.getNetwork()).chainId.toString(),
    deployer: deployer.address,
    contracts: {
      usdc, partyRegistry, normsRegistry, membershipNFT, franchise, cabinet,
      disputeResolver, ivotedNFT, voting, election, treasury, census, accessGate,
    },
    slateProposals,
    deployedAt: new Date().toISOString(),
  };

  const out = path.join(__dirname, "..", "deployed-addresses.json");
  fs.writeFileSync(out, JSON.stringify(addresses, null, 2));
  console.log(`\nAddresses written to ${out}`);

  // The frontend reads deployments keyed by chainId.
  const feOut = path.join(__dirname, "..", "..", "src", "lib", "chain", "deployments.json");
  const all = fs.existsSync(feOut) ? JSON.parse(fs.readFileSync(feOut, "utf8")) : {};
  all[addresses.chainId] = addresses;
  fs.writeFileSync(feOut, JSON.stringify(all, null, 2) + "\n");
  console.log(`Frontend deployments updated: ${feOut}`);

  console.log("\n========== Deployment Summary ==========");
  for (const [k, v] of Object.entries(addresses.contracts)) {
    console.log(`  ${k.padEnd(18)} ${v}`);
  }
  console.log("========================================\n");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
