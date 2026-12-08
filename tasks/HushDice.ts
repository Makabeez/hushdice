import { task, types } from "hardhat/config";

/**
 * Examples (Sepolia):
 *   npx hardhat --network sepolia hushdice:address
 *   npx hardhat --network sepolia hushdice:table --id 1
 *   npx hardhat --network sepolia hushdice:solo --bots 2
 */

task("hushdice:address", "Print the deployed HushDice address").setAction(async (_args, hre) => {
  const d = await hre.deployments.get("HushDice");
  console.log(d.address);
});

task("hushdice:table", "Print a table's public state")
  .addParam("id", "table id", undefined, types.int)
  .setAction(async ({ id }, hre) => {
    const d = await hre.deployments.get("HushDice");
    const game = await hre.ethers.getContractAt("HushDice", d.address);
    const phases = ["None", "Lobby", "Bidding", "Revealing", "BotThinking", "Finished"];
    const t = await game.getTable(id);
    const seats = await game.getSeats(id);
    console.log(`table #${id}  phase=${phases[Number(t.phase)]}  round=${t.round}  turn=seat ${t.turn}`);
    if (t.bidQty > 0n) console.log(`bid: ${t.bidQty} × ${t.bidFace}s by seat ${t.bidder}`);
    seats.forEach((s, i) => console.log(`  seat ${i}: ${s.bot ? "blind bot" : s.player}  dice=${s.dice}`));
    if (Number(t.phase) === 5) console.log(`winner: seat ${t.winner}`);
  });

task("hushdice:solo", "Open a solo table against blind bots and start it")
  .addOptionalParam("bots", "number of bots (1-3)", 2, types.int)
  .setAction(async ({ bots }, hre) => {
    const d = await hre.deployments.get("HushDice");
    const game = await hre.ethers.getContractAt("HushDice", d.address);
    const tx = await game.createTable(bots, true);
    const r = await tx.wait();
    console.log(`tx ${r?.hash}`);
    console.log(`table #${await game.tableCount()} started vs ${bots} blind bots`);
  });

task("hushdice:pump", "Resolve a table's pending public decryption (Liar count or bot decision)")
  .addParam("id", "table id", undefined, types.int)
  .setAction(async ({ id }, hre) => {
    await hre.fhevm.initializeCLIApi();
    const d = await hre.deployments.get("HushDice");
    const game = await hre.ethers.getContractAt("HushDice", d.address);
    for (let i = 0; i < 20; i++) {
      const t = await game.getTable(id);
      const phase = Number(t.phase);
      if (phase !== 3 && phase !== 4) {
        console.log(`table #${id} is not waiting on a decryption`);
        return;
      }
      const { clearValues, decryptionProof } = await hre.fhevm.publicDecrypt([t.pending]);
      const clear = Number(clearValues[t.pending as `0x${string}`]);
      const tx =
        phase === 3
          ? await game.resolveChallenge(id, clear, decryptionProof)
          : await game.resolveBot(id, clear, decryptionProof);
      await tx.wait();
      console.log(`${phase === 3 ? "count" : "bot decision"} = ${clear}  (${tx.hash})`);
    }
  });
