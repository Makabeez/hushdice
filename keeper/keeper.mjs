// HushDice keeper — resolves pending public decryptions (Liar counts + blind-bot decisions)
// so games never stall when nobody has the tab open. Anyone can run one; it holds no game power:
// it can only submit KMS-signed results, which the contract verifies.
//
//   RPC_URL=... HUSHDICE_ADDRESS=0x... KEEPER_PRIVATE_KEY=0x... node keeper/keeper.mjs
//
// Optional: POLL_MS (default 4000), LOOKBACK (how many recent tables to scan, default 50).
import { createInstance, SepoliaConfig } from "@zama-fhe/relayer-sdk/node";
import { Contract, JsonRpcProvider, Wallet } from "ethers";

const { RPC_URL, HUSHDICE_ADDRESS, KEEPER_PRIVATE_KEY } = process.env;
const POLL_MS = Number(process.env.POLL_MS ?? 4000);
const LOOKBACK = Number(process.env.LOOKBACK ?? 50);

for (const [k, v] of Object.entries({ RPC_URL, HUSHDICE_ADDRESS, KEEPER_PRIVATE_KEY })) {
  if (!v) {
    console.error(`missing env ${k}`);
    process.exit(1);
  }
}

const ABI = [
  "function tableCount() view returns (uint256)",
  "function getTable(uint256) view returns (tuple(address host,uint8 phase,uint8 seatCount,uint8 turn,uint8 bidQty,uint8 bidFace,uint8 bidder,uint8 challenger,uint8 winner,uint32 round,uint64 turnDeadline,bytes32 pending))",
  "function resolveChallenge(uint256 id, uint8 count, bytes decryptionProof)",
  "function resolveBot(uint256 id, uint8 result, bytes decryptionProof)",
];
const REVEALING = 3n;
const BOT_THINKING = 4n;

// One request per HTTP call: some public RPCs drop JSON-RPC batches, which ethers reports as
// "missing response for request". Static network skips a chain-id probe on every reconnect.
const provider = new JsonRpcProvider(RPC_URL, 11155111, { staticNetwork: true, batchMaxCount: 1 });
const wallet = new Wallet(KEEPER_PRIVATE_KEY, provider);
const game = new Contract(HUSHDICE_ADDRESS, ABI, wallet);
const fhe = await createInstance({ ...SepoliaConfig, network: RPC_URL });

const inFlight = new Set();

/** A hung relayer or RPC call must never freeze the loop: every await below is bounded. */
function withTimeout(promise, ms, what) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms / 1000}s`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function resolve(id, t) {
  const key = `${id}:${t.pending}`;
  if (inFlight.has(key)) return;
  inFlight.add(key);
  try {
    const { clearValues, decryptionProof } = await withTimeout(fhe.publicDecrypt([t.pending]), 90_000, "relayer");
    const clear = Number(clearValues[t.pending]);
    // Re-check: a player's browser may have resolved it while we waited for the relayer.
    const now = await game.getTable(id);
    if (now.pending !== t.pending) {
      log(`table ${id} already resolved by someone else`);
      return;
    }
    const tx =
      t.phase === REVEALING
        ? await game.resolveChallenge(id, clear, decryptionProof)
        : await game.resolveBot(id, clear, decryptionProof);
    log(`table ${id} ${t.phase === REVEALING ? "count" : "bot"}=${clear} → ${tx.hash}`);
    await withTimeout(tx.wait(), 180_000, "receipt");
  } catch (e) {
    log(`table ${id} resolve failed: ${e.shortMessage ?? e.message}`);
  } finally {
    inFlight.delete(key);
  }
}

async function tick() {
  const count = Number(await game.tableCount());
  for (let id = Math.max(1, count - LOOKBACK + 1); id <= count; id++) {
    const t = await game.getTable(id);
    // sequential on purpose: one hot wallet, so parallel sends would race on the nonce
    if (t.phase === REVEALING || t.phase === BOT_THINKING) await resolve(id, t);
  }
}

log(`keeper up — ${wallet.address} watching ${HUSHDICE_ADDRESS}`);
for (;;) {
  try {
    await tick();
  } catch (e) {
    log(`tick error: ${e.shortMessage ?? e.message}`);
  }
  await new Promise((r) => setTimeout(r, POLL_MS));
}
