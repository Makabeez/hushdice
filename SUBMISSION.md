# Submission kit — Zama Developer Program Mainnet Season 5 (Confidential Gaming)

Deadline: **14 December 2026, 23:59 AoE**. Form:
https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming

## Blocking checklist (nothing ships until every box is ticked)

- [x] Contract deployed to Sepolia and verified on Etherscan; address in README "Live" table
- [x] Frontend live on Vercel; URL in README
- [ ] Frontend opens and plays on a phone (MetaMask mobile browser)
- [x] Keeper running under PM2 and `pm2 save` done
- [x] Real Sepolia rounds with tx links in README (table #3: bot decision, liar call, KMS-verified count)
- [x] Play one game **to the end** (GameFinished) before recording, so "Watch a live table" lands on a finished game
- [x] Forum post published (12 Dec 2026):
      https://community.zama.org/t/hushdice-liars-dice-where-nobody-ever-sees-your-hand-season-5-confidential-gaming/4803
- [ ] 5–10 real testers from the Zama Discord / forum have played (tables they created, not yours)
- [ ] One human-vs-human table with a tester (shows multiplayer is real)
- [x] Screenshots in `assets/screens/` replaced with Sepolia captures
- [x] `npm run judge` passes (lint, 8 tests, fairness)
- [x] Full repo review done before push (secrets, `.env` files, deps)
- [ ] GitHub: secret scanning + push protection on
- [ ] 3-minute video recorded with your own face/voice (no AI voice), uploaded
- [ ] X post published from @GeiserJoe2 and pinned
- [ ] Form submitted; confirmation email received and saved
- [ ] Coding stops 24 h before the deadline; last day is video + distribution only

## Form copy

**Project name:** HushDice

**One-liner:** Liar's Dice where nobody ever sees your hand — dice rolled and counted under FHE, and only the count is
ever revealed.

**Description:** HushDice is Liar's Dice on the Zama Protocol. Every die is rolled onchain with FHE randomness and stays
encrypted; each player can decrypt only their own five. When someone calls "liar", the contract counts matching dice
across every hand under encryption and publicly decrypts a single number, verified onchain with the KMS signature. Hands
are never revealed, not even after the game, which is stronger privacy than the physical game. Solo players face "blind
bots" whose dice nobody can decrypt, not even the deployer; they decide whether to call you a liar by reasoning over
their sealed dice under FHE with an encrypted bluff coin. Measured on the FHEVM mock: worst transaction ≈ 11.5M of 20M
HCU, 10,000 dice uniform (χ² = 5.44), 99.4% statement coverage. Anyone can watch a table without a wallet: they see
exactly what a player outside the cups sees, and nothing more.

**What stays encrypted and why it matters:** every die (the game is the hidden hand), the per-player match counts, bot
dice and bot bluff coins. Public: bids, dice counts per player, and one count per challenge. If dice were public there
would be no bluffing, so no game.

**Fairness:** dice = floor(randEuint16 × 6 / 2^16), bias ≤ 1/65,536 per face; χ² check on 10,000 dice in the repo; every
count is submitted with a KMS proof and checked by `FHE.checkSignatures`, and a forged count reverts (tested).

**Links:**

- Live app: https://hushdice.vercel.app
- Contract (verified): https://sepolia.etherscan.io/address/0xb3918AF995f5BA40380c6E6a8F1A51dB3475e6e4#code
- Repo: https://github.com/Makabeez/hushdice
- Video: [YouTube link]
- X post: [link]

## X post (from @GeiserJoe2, pin it)

> Liar's Dice has one rule that matters: nobody sees your dice.
>
> On a public chain that rule is impossible. So I built HushDice on @zama:
>
> 🎲 dice rolled under FHE, only you can read yours 🗣️ call "liar" and the chain counts every hand in secret 🔓 it
> reveals one number. never the dice. not even after the game 🤖 solo? play blind bots whose dice even I can't decrypt
>
> Play or just watch, no wallet needed: hushdice.vercel.app Code: github.com/Makabeez/hushdice
>
> Built for the Zama Developer Program Season 5 #ConfidentialGaming

Reply under it with the reveal GIF and the contract link.

## 3-minute pitch script (real person, on camera or voice — no AI voice)

Rehearse it out loud, timed, once end-to-end the day before recording. Open the tabs first: live app, a finished game on
Etherscan, the README "Measured" table.

**0:00–0:15 — Hook (face to camera)** "Liar's Dice is five hundred years old and it has exactly one rule that matters:
nobody sees your dice. On a blockchain, everybody sees everything. So until now, this game couldn't exist onchain."

**0:15–0:40 — The idea** "HushDice rolls every die with Zama's FHE randomness. Your dice are encrypted and only you can
read them. When someone calls liar, the contract counts every hand under encryption and reveals one number. Not the
dice. Not even after the game."

**0:40–1:50 — Live demo (screen)**

- Click "Roll the dice" vs 3 bots. "Three blind bots. Their dice have no decrypt permission, for anyone, including me,
  the deployer."
- Peek: "One signature, no gas, and the relayer decrypts my hand in my browser."
- Bid, let bots raise. "The bot just reasoned over its own sealed dice under encryption, plus an encrypted coin flip so
  it can bluff."
- Call liar. Let the reveal play. "Six fives on the table. That's the only thing the chain revealed."
- Etherscan: show the resolveChallenge tx. "The count comes with a KMS signature, checked onchain. A fake count reverts;
  there's a test for it."

**1:50–2:30 — Why it's sound** "Dice are uniform: ten thousand encrypted rolls, chi-square 5.4, under the 11.07
threshold. Every transaction stays under the protocol limit, worst case 11.5 million of 20 million HCU, because I count
with a tree sum and roll with multiply-shift instead of encrypted division. Judges can rerun all of this in one command,
no wallet."

(If you're short on time, cut 10 s here.) "And you can watch any table without a wallet. Spectators see exactly what a
player sees from outside the cups: bids and counts, never a die."

**2:30–2:55 — What's next** "Next: cUSDT buy-ins with ERC-7984, so the pot is confidential too, and smarter bots."

**2:55–3:00 — CTA** "HushDice. Play it on Sepolia, link below."

## YouTube

**Title:** HushDice — Liar's Dice where nobody sees your hand (Zama FHE, onchain)

**Description:** Liar's Dice can't exist on a transparent blockchain: every hand would be public. HushDice fixes that
with fully homomorphic encryption on the Zama Protocol.

• Dice rolled onchain with FHE randomness; only you can decrypt yours • "Liar!" triggers an encrypted count of every
hand; only the total is revealed, verified with a KMS signature • Blind bots whose dice nobody can decrypt, deciding
under encryption with an encrypted bluff coin • 10,000-dice fairness check (χ² 5.44), worst tx 11.5M / 20M HCU

Play (Sepolia): https://hushdice.vercel.app Code: https://github.com/Makabeez/hushdice Contract:
https://sepolia.etherscan.io/address/0xb3918AF995f5BA40380c6E6a8F1A51dB3475e6e4#code

Built for the Zama Developer Program Mainnet Season 5 — Confidential Gaming.

#zama #fhe #web3gaming #ethereum #liarsdice

## Forum post (Zama community forum → Developer Program category)

**Title:** HushDice — Liar's Dice where nobody ever sees your hand (Season 5, Confidential Gaming)

Hi all, HushDice is my Season 5 entry: Liar's Dice for up to four players on Sepolia.

- Every die is rolled with `FHE.randEuint16` and stays encrypted; only its owner can user-decrypt it.
- "Liar!" makes the contract count matching dice across every hand under encryption. One number is publicly decrypted
  and checked with `FHE.checkSignatures`. No die is ever revealed, during or after the game.
- Solo play is against blind bots: seats whose dice have no decrypt grant at all. They decide call-or-raise under FHE,
  inside the transaction, with an encrypted bluff coin. No server holds their dice.
- Watch any table without a wallet.

Play: https://hushdice.vercel.app · Code: https://github.com/Makabeez/hushdice · Contract (verified):
https://sepolia.etherscan.io/address/0xb3918AF995f5BA40380c6E6a8F1A51dB3475e6e4#code

I'd love testers: open a table vs bots, or reply here and I'll open a human table you can join. Feedback on the UX and
the confidentiality design is very welcome.

## Tester ask (Discord / X DM, short)

> Building HushDice for Zama Season 5: Liar's Dice where the chain counts the dice without anyone seeing them. Got 5
> minutes for a game on Sepolia? hushdice.vercel.app (needs a little Sepolia ETH). Any bug or confusion, tell me
> straight.
