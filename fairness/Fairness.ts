/**
 * Fairness check: roll N tables of 20 encrypted dice on the FHEVM mock, decrypt them with the
 * test debugger, and report the face distribution with a chi-square goodness-of-fit test.
 *
 *   npm run fairness                 (default 50 tables = 1000 dice)
 *   TABLES=200 npm run fairness
 *
 * Writes fairness-report.json next to the repo root.
 */
import { FhevmType } from "@fhevm/hardhat-plugin";
import { writeFileSync } from "fs";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

// χ² critical values, 5 degrees of freedom.
// α = 0.05 is the verdict we report. It is a statistical test: a perfectly fair die still lands above 11.07 in 1 run
// out of 20, so the pass/fail gate uses α = 0.001 (1 in 1,000) to keep CI and `npm run judge` from flaking.
// A biased die fails both by a wide margin once the sample is large (try TABLES=500).
const CHI2_CRIT_5DF = 11.07;
const CHI2_GATE_5DF = 20.515;

describe("HushDice fairness", function () {
  it("encrypted dice are uniform (chi-square goodness of fit)", async function () {
    this.timeout(1_800_000);
    if (!fhevm.isMock) this.skip();
    const tables = Number(process.env.TABLES ?? 50);
    const [, player] = await ethers.getSigners();

    const game = await (await ethers.getContractFactory("HushDice")).deploy();
    await game.waitForDeployment();

    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < tables; i++) {
      await (await game.connect(player).createTable(3, true)).wait();
      const id = await game.tableCount();
      for (let s = 0; s < 4; s++) {
        for (const h of await game.getDice(id, s)) {
          counts[Number(await fhevm.debugger.decryptEuint(FhevmType.euint8, h))]++;
        }
      }
      if ((i + 1) % 10 === 0) process.stdout.write(`  ${i + 1}/${tables} tables\n`);
    }

    const n = counts.reduce((a, b) => a + b, 0);
    const expected = n / 6;
    const chi2 = counts.reduce((acc, c) => acc + (c - expected) ** 2 / expected, 0);
    const report = {
      dice: n,
      faces: Object.fromEntries(counts.map((c, i) => [i + 1, c])),
      expectedPerFace: expected,
      chiSquare: Number(chi2.toFixed(3)),
      criticalValue5df_alpha05: CHI2_CRIT_5DF,
      uniformAtAlpha05: chi2 < CHI2_CRIT_5DF,
      gateCriticalValue5df_alpha001: CHI2_GATE_5DF,
      method: "floor(randEuint16 * 6 / 2^16); theoretical max bias per face = 1/65536",
      network: "hardhat FHEVM mock",
    };
    console.table(counts.map((c, i) => ({ face: i + 1, count: c, share: `${((100 * c) / n).toFixed(2)}%` })));
    console.log(
      `χ² = ${report.chiSquare} (critical ${CHI2_CRIT_5DF} at α = 0.05) → ${
        report.uniformAtAlpha05 ? "uniform" : "outside α = 0.05 (happens 1 run in 20 with fair dice)"
      }`,
    );
    writeFileSync("fairness-report.json", JSON.stringify(report, null, 2));
    expect(chi2, `χ² ${report.chiSquare} exceeds the α = 0.001 gate ${CHI2_GATE_5DF}`).to.be.below(CHI2_GATE_5DF);
  });
});
