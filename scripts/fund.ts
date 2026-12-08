/**
 * Send Sepolia ETH from the deployer (first MNEMONIC account) to another address, e.g. the keeper.
 *   TO=0x... ETH=0.01 npx hardhat run scripts/fund.ts --network sepolia
 */
import { ethers } from "hardhat";

async function main() {
  const to = process.env.TO;
  if (!to) throw new Error("set TO=0x...");
  const eth = process.env.ETH ?? "0.01";
  const [deployer] = await ethers.getSigners();
  const tx = await deployer.sendTransaction({ to, value: ethers.parseEther(eth) });
  console.log(`sent ${eth} ETH to ${to}: ${tx.hash}`);
  await tx.wait();
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
