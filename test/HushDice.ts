import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { HushDice, HushDice__factory } from "../types";

const Phase = { None: 0, Lobby: 1, Bidding: 2, Revealing: 3, BotThinking: 4, Finished: 5 } as const;
const HCU_TX_LIMIT = 20_000_000;
const HCU_DEPTH_LIMIT = 5_000_000;

describe("HushDice", function () {
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;
  let carol: HardhatEthersSigner;
  let game: HushDice;
  let addr: string;
  const hcuSeen = { global: 0, depth: 0 };

  before(async function () {
    [, alice, bob, carol] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("HushDice unit tests run on the FHEVM mock only");
      this.skip();
    }
    const factory = (await ethers.getContractFactory("HushDice")) as HushDice__factory;
    game = await factory.deploy();
    addr = await game.getAddress();
  });

  after(function () {
    if (hcuSeen.global > 0) {
      console.log(`      worst tx HCU: ${hcuSeen.global.toLocaleString()} / ${HCU_TX_LIMIT.toLocaleString()}`);
      console.log(`      worst depth:  ${hcuSeen.depth.toLocaleString()} / ${HCU_DEPTH_LIMIT.toLocaleString()}`);
    }
  });

  // ─────────────────────────────────── helpers

  /** Send a tx, record its HCU footprint, and assert it stays inside the protocol limits. */
  async function send(p: Promise<{ wait: () => Promise<unknown> }>) {
    const tx = await p;
    const receipt = (await tx.wait()) as Parameters<typeof fhevm.computeTransactionHCU>[0];
    const hcu = fhevm.computeTransactionHCU(receipt);
    hcuSeen.global = Math.max(hcuSeen.global, hcu.globalHCU);
    hcuSeen.depth = Math.max(hcuSeen.depth, hcu.maxHCUDepth);
    expect(hcu.globalHCU).to.be.lessThan(HCU_TX_LIMIT);
    expect(hcu.maxHCUDepth).to.be.lessThan(HCU_DEPTH_LIMIT);
    return receipt;
  }

  /** Face indices (0..5) of a seat, read with the debugger — test-only ground truth. */
  async function trueHand(id: bigint, seat: number): Promise<number[]> {
    const out: number[] = [];
    // sequential on purpose: the mock coprocessor does not support concurrent decryptions
    for (const h of await game.getDice(id, seat))
      out.push(Number(await fhevm.debugger.decryptEuint(FhevmType.euint8, h)));
    return out;
  }

  async function trueCount(id: bigint, face: number): Promise<number> {
    const seats = await game.getSeats(id);
    let n = 0;
    for (let s = 0; s < seats.length; s++) {
      for (const d of await trueHand(id, s)) if (d === face - 1 || d === 0) n++;
    }
    return n;
  }

  /** Resolve any pending public decryption (challenge count or bot decision) via the KMS mock. */
  async function pump(id: bigint) {
    for (let guard = 0; guard < 50; guard++) {
      const t = await game.getTable(id);
      if (t.phase !== BigInt(Phase.Revealing) && t.phase !== BigInt(Phase.BotThinking)) return;
      const { clearValues, decryptionProof } = await fhevm.publicDecrypt([t.pending]);
      const clear = Number(clearValues[t.pending as `0x${string}`]);
      if (t.phase === BigInt(Phase.Revealing)) await send(game.resolveChallenge(id, clear, decryptionProof));
      else await send(game.resolveBot(id, clear, decryptionProof));
    }
    throw new Error("pump: stuck");
  }

  function lastTableId() {
    return game.tableCount();
  }

  // ─────────────────────────────────── confidentiality

  it("each player can decrypt only their own dice; blind-bot dice are decryptable by nobody", async function () {
    await send(game.connect(alice).createTable(1, false));
    const id = await lastTableId();
    await send(game.connect(bob).join(id));
    await send(game.connect(alice).start(id));

    const aliceDice = await game.getDice(id, 0);
    expect(aliceDice.length).to.eq(5);
    for (const h of aliceDice) {
      const v = await fhevm.userDecryptEuint(FhevmType.euint8, h, addr, alice);
      expect(v).to.be.gte(0n).and.lte(5n);
    }
    // Bob cannot read Alice's dice
    await expect(fhevm.userDecryptEuint(FhevmType.euint8, aliceDice[0], addr, bob)).to.be.rejected;
    // Alice cannot read the bot's dice (seat 1), and neither can the deployer
    const botDice = await game.getDice(id, 1);
    await expect(fhevm.userDecryptEuint(FhevmType.euint8, botDice[0], addr, alice)).to.be.rejected;
    const [deployer] = await ethers.getSigners();
    await expect(fhevm.userDecryptEuint(FhevmType.euint8, botDice[0], addr, deployer)).to.be.rejected;
    // And no individual die is publicly decryptable
    await expect(fhevm.publicDecrypt([aliceDice[0]])).to.be.rejected;
  });

  it("a Liar call reveals only the aggregate count, and it matches the hidden hands", async function () {
    await send(game.connect(alice).createTable(0, false));
    const id = await lastTableId();
    await send(game.connect(bob).join(id));
    await send(game.connect(alice).start(id));

    await send(game.connect(alice).bid(id, 3, 4));
    const r = await send(game.connect(bob).callLiar(id));
    const opened = r.logs.map((l) => game.interface.parseLog(l)).find((e) => e?.name === "LiarCalled");
    expect(opened?.name).to.eq("LiarCalled");

    const expected = await trueCount(id, 4);
    const t = await game.getTable(id);
    expect(t.phase).to.eq(Phase.Revealing);
    const { clearValues, decryptionProof } = await fhevm.publicDecrypt([t.pending]);
    expect(Number(clearValues[t.pending as `0x${string}`])).to.eq(expected);

    // The individual dice behind that count are still private
    const aliceDie = (await game.getDice(id, 0))[0];
    await expect(fhevm.publicDecrypt([aliceDie])).to.be.rejected;

    await expect(game.resolveChallenge(id, expected, decryptionProof))
      .to.emit(game, "ChallengeResolved")
      .withArgs(id, 1, 1, 0, 3, 4, expected, expected >= 3 ? 1 : 0);

    const seats = await game.getSeats(id);
    const loser = expected >= 3 ? 1 : 0;
    expect(seats[loser].dice).to.eq(4);
    expect(seats[1 - loser].dice).to.eq(5);
    const after = await game.getTable(id);
    expect(after.round).to.eq(2);
    expect(after.turn).to.eq(loser); // loser opens the next round
  });

  it("rejects a forged count (KMS signature check)", async function () {
    await send(game.connect(alice).createTable(0, false));
    const id = await lastTableId();
    await send(game.connect(bob).join(id));
    await send(game.connect(alice).start(id));
    await send(game.connect(alice).bid(id, 2, 5));
    await send(game.connect(bob).callLiar(id));
    const t = await game.getTable(id);
    const { clearValues, decryptionProof } = await fhevm.publicDecrypt([t.pending]);
    const real = Number(clearValues[t.pending as `0x${string}`]);
    await expect(game.resolveChallenge(id, real + 1, decryptionProof)).to.be.reverted;
  });

  // ─────────────────────────────────── rules

  it("enforces turn order and strictly increasing bids", async function () {
    await send(game.connect(alice).createTable(0, false));
    const id = await lastTableId();
    await send(game.connect(bob).join(id));
    await expect(game.connect(bob).start(id)).to.be.revertedWithCustomError(game, "NotHost");
    await send(game.connect(alice).start(id));

    await expect(game.connect(bob).bid(id, 1, 2)).to.be.revertedWithCustomError(game, "NotYourTurn");
    await expect(game.connect(alice).callLiar(id)).to.be.revertedWithCustomError(game, "NoBidToChallenge");
    await expect(game.connect(alice).bid(id, 1, 1)).to.be.revertedWithCustomError(game, "InvalidBid"); // ones are wild
    await expect(game.connect(alice).bid(id, 1, 7)).to.be.revertedWithCustomError(game, "InvalidBid");
    await expect(game.connect(alice).bid(id, 11, 2)).to.be.revertedWithCustomError(game, "InvalidBid"); // > dice on table
    await send(game.connect(alice).bid(id, 3, 4));
    await expect(game.connect(bob).bid(id, 3, 3)).to.be.revertedWithCustomError(game, "InvalidBid");
    await expect(game.connect(bob).bid(id, 2, 6)).to.be.revertedWithCustomError(game, "InvalidBid");
    await send(game.connect(bob).bid(id, 3, 5)); // same qty, higher face
    await send(game.connect(alice).bid(id, 4, 2)); // higher qty, any face
  });

  it("lobby rules: max 4 seats, no double join, need 2 to start", async function () {
    await send(game.connect(alice).createTable(0, false));
    const id = await lastTableId();
    await expect(game.connect(alice).start(id)).to.be.revertedWithCustomError(game, "NotEnoughPlayers");
    await expect(game.connect(alice).join(id)).to.be.revertedWithCustomError(game, "AlreadySeated");
    await send(game.connect(bob).join(id));
    await send(game.connect(alice).addBot(id));
    await send(game.connect(carol).join(id));
    const [, , , , dave] = await ethers.getSigners();
    await expect(game.connect(dave).join(id)).to.be.revertedWithCustomError(game, "TableFull");
    await expect(game.connect(alice).createTable(4, false)).to.be.revertedWithCustomError(game, "TableFull");
  });

  it("a stalled human can be timed out and loses a die", async function () {
    await send(game.connect(alice).createTable(0, false));
    const id = await lastTableId();
    await send(game.connect(bob).join(id));
    await send(game.connect(alice).start(id));
    await expect(game.connect(bob).claimTimeout(id)).to.be.revertedWithCustomError(game, "TooEarly");
    await time.increase(11 * 60);
    await expect(game.connect(bob).claimTimeout(id)).to.emit(game, "TimedOut").withArgs(id, 1, 0);
    expect((await game.getSeats(id))[0].dice).to.eq(4);
  });

  // ─────────────────────────────────── fairness

  it("dice are always valid faces (0..5 internally) across many rolls", async function () {
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6; i++) {
      await send(game.connect(alice).createTable(3, true)); // 20 dice per table
      const id = await lastTableId();
      for (let s = 0; s < 4; s++) for (const d of await trueHand(id, s)) counts[d]++;
    }
    expect(counts.reduce((a, b) => a + b, 0)).to.eq(120);
    for (const c of counts) expect(c).to.be.greaterThan(0); // P(any face absent in 120 rolls) ≈ 6e-9
  });

  // ─────────────────────────────────── end-to-end vs blind bots

  it("solo game vs 3 blind bots plays to a finish inside HCU limits", async function () {
    this.timeout(1_800_000);
    for (let g = 0; g < Number(process.env.GAMES ?? 1); g++) {
      await send(game.connect(alice).createTable(3, true));
      const id = await lastTableId();

      for (let step = 0; step < 400; step++) {
        await pump(id);
        const t = await game.getTable(id);
        if (t.phase === BigInt(Phase.Finished)) break;
        expect(t.phase).to.eq(Phase.Bidding);
        expect(Number(t.turn)).to.eq(0); // bots auto-play, so it's always Alice when we get here

        // Alice's simple honest strategy: call if the bid exceeds her matches + others/3, else raise.
        const mine: number[] = [];
        for (const h of await game.getDice(id, 0)) {
          mine.push(Number(await fhevm.userDecryptEuint(FhevmType.euint8, h, addr, alice)));
        }
        const total = Number(await game.totalDice(id));
        const qty = Number(t.bidQty);
        if (qty === 0) {
          const best = [2, 3, 4, 5, 6].sort(
            (a, b) =>
              mine.filter((d) => d === b - 1 || d === 0).length - mine.filter((d) => d === a - 1 || d === 0).length,
          )[0];
          await send(game.connect(alice).bid(id, 1, best));
          continue;
        }
        const face = Number(t.bidFace);
        const myHits = mine.filter((d) => d === face - 1 || d === 0).length;
        const plausible = myHits + Math.floor((total - mine.length) / 3);
        if (qty >= total || qty > plausible) await send(game.connect(alice).callLiar(id));
        else await send(game.connect(alice).bid(id, qty + 1, face));
      }

      const t = await game.getTable(id);
      expect(t.phase).to.eq(Phase.Finished);
      const seats = await game.getSeats(id);
      expect(seats.filter((s) => s.dice > 0n).length).to.eq(1);
      expect(seats[Number(t.winner)].dice).to.be.greaterThan(0n);
      expect(Number(t.round)).to.be.greaterThan(10); // 15 dice must be lost before a winner exists
    }
  });
});
