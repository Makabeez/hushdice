<p align="center">
  <img src="assets/banner.svg" alt="HushDice — Liar's Dice where nobody ever sees your hand" width="100%" />
</p>

<h3 align="center">Liar's Dice where nobody ever sees your hand — not your opponents, not the bots, not the chain, not after the game.</h3>

<p align="center">
  <a href="https://hushdice.vercel.app"><img src="https://img.shields.io/badge/Play-Live%20on%20Sepolia-C9A24A?style=for-the-badge" alt="Play live" /></a>
  <a href="https://sepolia.etherscan.io/address/0xb3918AF995f5BA40380c6E6a8F1A51dB3475e6e4#code"><img src="https://img.shields.io/badge/Contract-Verified%20on%20Sepolia-A3223A?style=for-the-badge" alt="Contract verified on Sepolia" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-BSD--3--Clause--Clear-2F2342?style=for-the-badge" alt="License" /></a>
  <a href="https://docs.zama.org/protocol"><img src="https://img.shields.io/badge/Built%20on-Zama%20Protocol-FFD208?style=for-the-badge" alt="Built on Zama Protocol" /></a>
</p>
<p align="center">
  <img src="https://img.shields.io/badge/Solidity-0.8.27-363636?logo=solidity" alt="Solidity" />
  <img src="https://img.shields.io/badge/FHEVM-0.11-6E1426" alt="FHEVM" />
  <img src="https://img.shields.io/badge/tests-8%20passing-2ea44f" alt="tests" />
  <img src="https://img.shields.io/badge/coverage-99.4%25%20stmts-2ea44f" alt="coverage" />
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React" />
</p>

> Built for the **Zama Developer Program — Mainnet Season 5: Confidential Gaming**. Liar's Dice has been played with
> cups for 500 years because the whole game is one hidden fact. On a transparent chain that fact is public, so the game
> cannot exist. HushDice puts it back under the cup.

> [!WARNING] This project is not audited, endorsed or operated by Zama. Use at your own risk.

---

## Live

|                       |                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Play                  | **[hushdice.vercel.app](https://hushdice.vercel.app)**: MetaMask on Sepolia, free                                                    |
| Watch, no wallet      | [hushdice.vercel.app](https://hushdice.vercel.app) → _Watch a live table_. Every cup stays sealed for spectators too                 |
| Contract (verified)   | [`0xb3918AF995f5BA40380c6E6a8F1A51dB3475e6e4`](https://sepolia.etherscan.io/address/0xb3918AF995f5BA40380c6E6a8F1A51dB3475e6e4#code) |
| Judge path, no wallet | `npm ci && npm run judge` (≈ 1 min, see [below](#judge-in-one-command))                                                              |

<p align="center">
  <img src="assets/screens/table.jpg" alt="Live on Sepolia: your own dice lifted for your eyes only, both blind bots' cups sealed, and your odds read from your own hand" width="49%" />
  <img src="assets/screens/reveal.jpg" alt="Live on Sepolia: the chain counted every hand under encryption and revealed one number" width="49%" />
</p>
<p align="center"><sub>Both captures are from a real game on Sepolia (table #4), not a local node.</sub></p>

### A real game you can check on Etherscan

Table #3, played against two blind bots. Every step is a Sepolia transaction:

| Step                                                                                   | Transaction                                                                                                           |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Table opens, 15 dice rolled under FHE, each hand granted only to its owner             | [`0xb18034…7703`](https://sepolia.etherscan.io/tx/0xb1803482541bbdba6ee870dcdd70b29df320b000733268e47d58625633817703) |
| A blind bot weighs the bid against its sealed dice (`BotThinking`, encrypted decision) | [`0xca9a27…0fb3`](https://sepolia.etherscan.io/tx/0xca9a27611c356fe07cdaad540e260549a3f85a068c6fbfe640bc6505e9fa0fb3) |
| The decision is decrypted with a KMS proof and verified on chain: the bot raises       | [`0x747653…fe65`](https://sepolia.etherscan.io/tx/0x7476535b0eba4a568fdb1468ebb5370eb9d6bd21447e9e09fb44291ff7b6fe65) |
| "Liar!" on 6 × sixes: the contract counts every hand under encryption                  | [`0xee8bd1…0d1e`](https://sepolia.etherscan.io/tx/0xee8bd159c97abac8f551e6ec125711d68a0cced991c35ffe9f529a1a879d0d1e) |
| Count = 5, KMS-verified. The bot overbid and loses a die. No die was ever made public  | [`0x4d67ff…bd04`](https://sepolia.etherscan.io/tx/0x4d67ff94e76a5aa4e73ed9e415a72797836f40518386091687f44b42b42abd04) |

And a full game to the end: table #5, one human against a blind bot, six rounds, each one settled by a count taken under
encryption. The human won with 4 dice to 0 and no hand was ever revealed:
[`GameFinished` `0xbeef4f…38f4`](https://sepolia.etherscan.io/tx/0xbeef4f119303b70f00664398eac5f4469861fcffdc440edb79d6f19d385938f4).

## Why this game only works with FHE

In Liar's Dice everybody bids on how many dice on the table show a face, while seeing only their own five. Someone calls
"liar", the cups lift, and either the bidder or the caller loses a die.

Put that on a normal chain and it breaks at every step:

| Moment         | On a transparent chain                                         | On HushDice                                                                                     |
| -------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| The roll       | Every die is readable in storage the moment it's rolled        | Each die is an `euint8` from `FHE.randEuint16`; only its owner holds an ACL grant to decrypt it |
| Bidding        | Bids are trivially "provably true or false" — nobody can bluff | Bids are public, dice aren't, so bluffing works exactly as at a real table                      |
| "Liar!"        | You'd have to reveal every hand to settle it                   | The contract counts matching dice **under encryption** and publicly decrypts **one number**     |
| After the game | Every hand of every round is on the explorer forever           | Hands are never decrypted — not at the call, not at game end, not ever                          |
| Playing a bot  | The house can read your hand, or you can read the bot's        | Blind-bot dice have **no** decrypt grant. Not the deployer, not you, not the keeper             |

The settlement improves on the physical game: at a real table, calling "liar" exposes everyone's dice. Here it exposes
only the count. A bluff you made three rounds ago can never be audited by the player you bluffed.

## How a round plays

1. **Roll.** On round start the contract rolls 5 encrypted dice per player (`floor(rand16 × 6 / 2¹⁶)` — multiply-shift,
   no encrypted division) and grants each player decrypt rights on their own five.
2. **Peek.** You sign one EIP-712 message per day (no gas) and the Zama relayer user-decrypts your hand in the browser.
   Nobody else can.
3. **Bid.** Raise the quantity, or keep it and raise the face. Ones are wild, so bids are on faces 2–6.
4. **Call liar.** The contract builds `Σ (die == face ∨ die == 1)` over every live die as a pairwise FHE tree sum, marks
   the result publicly decryptable, and waits.
5. **Reveal.** Anyone (your browser, or the keeper) fetches the KMS-signed decryption and submits it.
   `FHE.checkSignatures` rejects any forged count. Count ≥ bid → the caller loses a die, otherwise the bidder does.
6. **Next round.** The loser opens. Dice are rerolled. Last player holding dice wins.

### Blind bots

Solo play is against **blind bots**: seats whose dice nobody can decrypt. On its turn a bot works out, under encryption:

```
call  =  (myMatches + coin) < need        coin ∈ {0,1} is an encrypted bluff flip
need  =  bidQty − ⌊(otherDice) / 3⌋       public: expected matches among the other dice
result = call ? tableCount + 1 : 0        one decryption settles a call in a single round-trip
```

Only `result` is decrypted. If the bot raises, the world learns "the bot found the bid plausible" — the same information
a human leaks by raising. Its dice, its match count and its coin flip stay sealed. Bots skip the encrypted step when the
move is forced (bid already claims every die → call) or obvious (bid ≤ what the other dice should hold → raise), so
they're fast where it doesn't matter and thoughtful where it does.

## Design choices worth arguing about

**Reveal the count, not just "true / false".** When a call settles, HushDice decrypts the number of matching dice. A
one-bit verdict would leak less, and we chose the count on purpose: it is exactly what a real table learns when the cups
lift, minus every individual die. It feeds the next round's reasoning ("there were five sixes out there"), which is what
makes Liar's Dice a game of inference rather than a coin toss. What never leaves the chain is _whose_ dice they were.
The count is a game-design decision, not a shortcut.

**Bots are a contract, not a server.** A blind bot has no private key, no backend and no operator who can peek. Its dice
have no decrypt grant at all, and its call-or-raise decision is computed under FHE inside the transaction. The keeper
only relays KMS-signed results that `FHE.checkSignatures` verifies, so it can stall a game but never steer one, and
anyone (including your own browser) can do its job.

**Up to four seats.** Mix friends and bots at one table. Four is where the worst-case transaction stays well inside the
HCU budget (see below).

**Spectators see what the table sees.** Open any table without a wallet: bids, table talk and every counted total stream
in live, and every cup stays sealed. There is no "admin view" because there is nothing to view.

## Architecture

```
                         ┌──────────────────────── Sepolia ────────────────────────┐
  Browser (React)        │  HushDice.sol                     Zama Protocol         │
 ┌───────────────────┐   │ ┌────────────────────────────┐   ┌──────────────────┐   │
 │ bid / callLiar ───┼───┼─▶ rules, turns, timeouts     │   │ FHEVM executor   │   │
 │                   │   │ │ _rollDie()   ──────────────┼──▶│ rand · mul · shr │   │
 │ peek: userDecrypt │   │ │ _countMatches() tree-sum ──┼──▶│ eq · or · add    │   │
 │   (EIP-712 sig) ◀─┼───┼─┤ ACL: allow(die, owner)     │   │ ACL              │   │
 │                   │   │ │ makePubliclyDecryptable ───┼──▶│ KMS (threshold)  │   │
 │ resolve…() ───────┼───┼─▶ FHE.checkSignatures(proof) │◀──┤ signed cleartext │   │
 └─────────▲─────────┘   │ └────────────────────────────┘   └────────▲─────────┘   │
           │             └────────────────────────────────────────────┼─────────────┘
           │        Zama relayer (user + public decryption)           │
           └──────────────────────────────────────────────────────────┘
  keeper/keeper.mjs — optional: auto-submits pending counts and bot decisions so games never stall
```

| Layer    | Stack                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------- |
| Contract | Solidity 0.8.27, `@fhevm/solidity` 0.11 (`FHE`, `ZamaEthereumConfig`), Hardhat + `@fhevm/hardhat-plugin` mock |
| Frontend | React 18, Vite 6, ethers v6, `@zama-fhe/relayer-sdk` 0.4 (self-hosted WASM)                                   |
| Keeper   | Node 22, ethers v6, relayer SDK (node build), PM2                                                             |

## Measured, not asserted

Every constant below comes from a run you can reproduce with `npm run judge`.

| What                  | Result                                                        | How                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worst transaction HCU | **11.54 M of 20 M** limit (worst of 15 full 4-seat games)     | `GAMES=15 npx hardhat test --grep "solo game"` — `fhevm.computeTransactionHCU` on every tx; the peak is a challenge that starts a new round where a bot must decide in the same tx |
| Worst HCU depth       | **0.98 M of 5 M** limit                                       | same run; the tree sum keeps the count's depth logarithmic                                                                                                                         |
| Dice uniformity       | **10,000 dice, χ² = 5.44** (critical 11.07 at α = 0.05, 5 df) | `TABLES=500 npm run fairness` → `fairness-report.json`                                                                                                                             |
| Theoretical bias      | ≤ 1 / 65,536 per face                                         | 65,536 outcomes split 10,922 / 10,923 across six faces                                                                                                                             |
| Coverage              | 99.4 % statements, 100 % functions, 86.6 % branches           | `npm run coverage`                                                                                                                                                                 |

Design choices those numbers forced:

- **4 seats max.** Rolling 20 dice plus a bot's full encrypted decision in the same transaction is the HCU peak. A fifth
  player would push the worst case toward the limit.
- **Multiply-shift dice, not `rem`.** An encrypted 16-bit remainder alone costs 580 k HCU per die; the whole
  multiply-shift roll costs ≈ 320 k with the same bias bound.
- **Pairwise tree sum.** A linear sum over 20 dice chains 20 additions in sequence; the tree needs 5 levels, which keeps
  the depth far from its limit.

### Real vs simulated

| Component                                                                 | Status                                                                                                                                   |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Contract logic, ACL, randomness, encrypted counting, KMS signature checks | **Real** — runs unchanged on Sepolia                                                                                                     |
| Unit tests, HCU numbers, fairness run                                     | **Simulated** — Zama's FHEVM mock (same HCU table and limits as the host contracts; mock randomness is not the production coprocessor's) |
| Screenshots and transactions above                                        | **Real** — Sepolia, through the deployed frontend and the Zama relayer                                                                   |
| Blind-bot strategy                                                        | Real but deliberately simple (one threshold + an encrypted coin)                                                                         |

## Judge in one command

No wallet, no RPC, no tokens:

```bash
npm ci && npm run judge
```

That compiles the contract, runs the 8 tests on the FHEVM mock (confidentiality, rules, a forged-count rejection, a
complete game against three blind bots with HCU checked on every transaction), then rolls 1,000 encrypted dice and
prints the χ² fairness check.

The tests that carry the confidentiality claims:

- `each player can decrypt only their own dice; blind-bot dice are decryptable by nobody` — Bob is refused Alice's dice,
  Alice and the deployer are refused the bot's, and nothing is publicly decryptable.
- `a Liar call reveals only the aggregate count, and it matches the hidden hands` — the decrypted count equals the
  ground truth, and the dice behind it stay sealed.
- `rejects a forged count (KMS signature check)` — submitting count + 1 with a real proof reverts.

## Contract surface

```solidity
function createTable(uint8 bots, bool startNow) external returns (uint256 id); // solo: createTable(2, true)
function join(uint256 id) external;
function addBot(uint256 id) external; // host, lobby only
function start(uint256 id) external; // host

function bid(uint256 id, uint8 qty, uint8 face) external; // face 2..6, ones wild
function callLiar(uint256 id) external; // starts the encrypted count
function resolveChallenge(uint256 id, uint8 count, bytes calldata proof) external; // anyone
function resolveBot(uint256 id, uint8 result, bytes calldata proof) external; // anyone
function claimTimeout(uint256 id) external; // human idle > 10 min loses a die

function getDice(uint256 id, uint8 seat) external view returns (euint8[] memory); // only the owner can decrypt
```

The heart of it, the encrypted count:

```solidity
function _collectHits(
  uint256 id,
  uint8 seatIdx,
  uint8 faceIdx,
  euint8[] memory terms,
  uint256 k
) private returns (uint256) {
  euint8[START_DICE] storage hand = _dice[id][seatIdx];
  for (uint8 d = 0; d < _seats[id][seatIdx].dice; ++d) {
    ebool hit = FHE.or(FHE.eq(hand[d], faceIdx), FHE.eq(hand[d], uint8(0))); // face or wild one
    terms[k] = FHE.asEuint8(hit);
    ++k;
  }
  return k;
}
```

## Run it yourself

```bash
npm ci
npm test                         # 8 tests on the FHEVM mock
npm run fairness                 # χ² on 1,000 encrypted dice (TABLES=500 for 10,000)
npm run coverage
```

### Deploy to Sepolia

```bash
npx hardhat vars set MNEMONIC          # throwaway deployer with Sepolia ETH
npx hardhat vars set SEPOLIA_RPC_URL   # optional; defaults to a free public Sepolia RPC
npx hardhat vars set ETHERSCAN_API_KEY # optional, for verification
npm run deploy:sepolia
npx hardhat verify --network sepolia <address>
npx hardhat --network sepolia hushdice:solo --bots 2   # smoke test: opens a table vs 2 bots
npx hardhat --network sepolia hushdice:table --id 1
npx hardhat --network sepolia hushdice:pump --id 1     # resolve a pending count / bot decision by hand
```

### Frontend

```bash
cd frontend
cp .env.example .env            # set VITE_HUSHDICE_ADDRESS
npm ci
npm run dev                     # http://localhost:5173
```

`npm run dev` and `npm run build` copy the relayer SDK bundle and its WASM into `public/` first (the SDK resolves
`/tfhe_bg.wasm` from the site root). Deploy `frontend/` to Vercel as-is; `vercel.json` is included.

### Keeper (optional, recommended for the live demo)

Pending counts and bot decisions can be resolved by anyone. The browser offers a "reveal it yourself" button after 45 s,
but a keeper makes bot games feel instant:

```bash
cp keeper/.env.example keeper/.env   # RPC_URL, HUSHDICE_ADDRESS, a throwaway KEEPER_PRIVATE_KEY
pm2 start keeper/ecosystem.config.cjs && pm2 save
```

The keeper has no power over the game. It can only submit KMS-signed results, which the contract verifies.

## Honest limits

- **Bot play is simple.** One threshold plus an encrypted bluff coin. Its opening bid is a public heuristic and reveals
  nothing about its dice.
- **A bot's decision leaks one bit** ("this bid looks plausible to me"). That's inherent to playing, and it's the same
  bit a human leaks by raising.
- **Liveness depends on someone submitting decryptions.** Anyone can; the keeper makes it automatic. A stalled human
  loses a die after 10 minutes via `claimTimeout`.
- **Randomness trusts the Zama coprocessor**, like every FHEVM app. The fairness test validates the distribution and the
  mapping, not the coprocessor's entropy.
- **No stakes yet.** Tables are free. A cUSDT (ERC-7984) buy-in pot is the natural next step and fits the same flow.

## Attribution

Built on Zama's [fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template) and the
[Zama Protocol](https://docs.zama.org/protocol). Liar's Dice is a traditional game in the public domain. Fonts: Big
Shoulders Display and Instrument Sans (SIL OFL).

## License

[BSD-3-Clause-Clear](LICENSE).
