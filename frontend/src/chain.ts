import {
  BrowserProvider,
  Contract,
  Interface,
  JsonRpcProvider,
  JsonRpcSigner,
  type Eip1193Provider,
  type TransactionReceipt,
} from "ethers";
import abi from "./HushDice.abi.json";

export const ADDRESS = (import.meta.env.VITE_HUSHDICE_ADDRESS ?? "") as string;
export const SEPOLIA_CHAIN_ID = 11155111;
export const iface = new Interface(abi);

/**
 * All reads, log queries and receipt polling go through this RPC, never through the wallet.
 * Wallet RPCs (MetaMask, Rabby) throttle polling and return opaque errors such as
 * "could not coalesce error" or "missing revert data". The wallet is used only to sign.
 */
export const READ_RPC =
  (import.meta.env.VITE_SEPOLIA_RPC as string | undefined) || "https://ethereum-sepolia-rpc.publicnode.com";
export const readProvider = new JsonRpcProvider(READ_RPC, SEPOLIA_CHAIN_ID, { staticNetwork: true });
export const reader = new Contract(ADDRESS || "0x0000000000000000000000000000000000000000", abi, readProvider);

export const Phase = { None: 0, Lobby: 1, Bidding: 2, Revealing: 3, BotThinking: 4, Finished: 5 } as const;

export type TableState = {
  host: string;
  phase: number;
  seatCount: number;
  turn: number;
  bidQty: number;
  bidFace: number;
  bidder: number;
  challenger: number;
  winner: number;
  round: number;
  turnDeadline: number;
  pending: string;
};

export type SeatState = { player: string; bot: boolean; dice: number };

declare global {
  interface Window {
    ethereum?: Eip1193Provider & {
      on?: (event: string, cb: (...a: unknown[]) => void) => void;
      removeListener?: (event: string, cb: (...a: unknown[]) => void) => void;
    };
  }
}

export type Wallet = { provider: BrowserProvider; signer: JsonRpcSigner; address: string; game: Contract };

export async function connectWallet(): Promise<Wallet> {
  if (!window.ethereum) throw new Error("No browser wallet found. Install MetaMask or Rabby, then reload.");
  await window.ethereum.request({ method: "eth_requestAccounts" });
  await ensureSepolia();
  const provider = new BrowserProvider(window.ethereum);
  const signer = await provider.getSigner();
  return { provider, signer, address: await signer.getAddress(), game: new Contract(ADDRESS, abi, signer) };
}

async function ensureSepolia() {
  const eth = window.ethereum!;
  const current = Number(await eth.request({ method: "eth_chainId" }));
  if (current === SEPOLIA_CHAIN_ID) return;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
  } catch {
    throw new Error("HushDice runs on Sepolia. Switch your wallet to Sepolia and try again.");
  }
}

export function toTable(t: Record<string, unknown> & unknown[]): TableState {
  return {
    host: String(t[0]),
    phase: Number(t[1]),
    seatCount: Number(t[2]),
    turn: Number(t[3]),
    bidQty: Number(t[4]),
    bidFace: Number(t[5]),
    bidder: Number(t[6]),
    challenger: Number(t[7]),
    winner: Number(t[8]),
    round: Number(t[9]),
    turnDeadline: Number(t[10]),
    pending: String(t[11]),
  };
}

export function toSeats(raw: unknown[]): SeatState[] {
  return raw.map((s) => {
    const r = s as unknown[];
    return { player: String(r[0]), bot: Boolean(r[1]), dice: Number(r[2]) };
  });
}

/** Turn any revert or wallet error into one plain sentence. */
export function explain(e: unknown): string {
  const err = e as {
    code?: string | number;
    data?: string;
    revert?: { name?: string };
    info?: { error?: { data?: string; code?: number } };
    shortMessage?: string;
    message?: string;
  };
  if (isRejection(e)) return "You rejected the request in your wallet.";
  const data = err?.data ?? err?.info?.error?.data;
  if (typeof data === "string" && data.startsWith("0x")) {
    try {
      const parsed = iface.parseError(data);
      const map: Record<string, string> = {
        NotYourTurn: "It isn't your turn.",
        InvalidBid: "That bid doesn't beat the current one.",
        NoBidToChallenge: "There's no bid to call yet.",
        WrongPhase: "The table moved on. Refreshing.",
        TableFull: "That table is full.",
        AlreadySeated: "You're already at this table.",
        NotEnoughPlayers: "You need at least two seats to start.",
        NotHost: "Only the host can do that.",
        TooEarly: "The turn timer hasn't run out yet.",
      };
      if (parsed) return map[parsed.name] ?? parsed.name;
    } catch {
      /* fall through */
    }
  }
  if (err?.revert?.name) return err.revert.name;
  const msg = err?.shortMessage ?? err?.message ?? "";
  if (/coalesce|missing revert data|failed to fetch|timeout|429|rate/i.test(msg)) {
    return "The network didn't answer. Try again in a few seconds.";
  }
  return err?.shortMessage ?? err?.message ?? "Something went wrong.";
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const FACE_NAMES = ["", "ones", "twos", "threes", "fours", "fives", "sixes"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRejection(e: unknown): boolean {
  const err = e as { code?: string | number; info?: { error?: { code?: number } } };
  return err?.code === "ACTION_REJECTED" || err?.code === 4001 || err?.info?.error?.code === 4001;
}

/** Poll the read RPC for a receipt, shrugging off transient errors. */
async function waitReceipt(hash: string, timeoutMs = 180_000): Promise<TransactionReceipt | null> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = await readProvider.getTransactionReceipt(hash);
      if (r) return r;
    } catch {
      /* transient RPC error: keep polling */
    }
    await sleep(2500);
  }
  return null;
}

/** True once the account's mined nonce moves past `before`. */
async function nonceAdvanced(address: string, before: number, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      if ((await readProvider.getTransactionCount(address, "latest")) > before) return true;
    } catch {
      /* keep polling */
    }
    await sleep(3000);
  }
  return false;
}

/**
 * Simulate and estimate on the read RPC (clear revert reasons, no wallet-side estimation),
 * let the wallet sign and broadcast, then confirm on the read RPC.
 *
 * Some wallets broadcast the transaction and still return an error afterwards
 * ("could not coalesce error"). When that happens we trust the chain: if the account's
 * nonce advances, the move went through. Returns null in that case (no receipt in hand).
 */
const GWEI = 1_000_000_000n;
const TIP = GWEI / 100n; // 0.01 gwei: Sepolia blocks are far from full, so a tiny tip is included
const MAX_FEE_FLOOR = GWEI / 20n; // 0.05 gwei

/**
 * Fees taken from the chain itself, suggested to the wallet. Some wallets quote a "market" Sepolia fee
 * hundreds of times above what blocks actually need, then refuse a small testnet balance (and would
 * overpay the tip on every move). Max fee leaves room for the base fee to triple before inclusion.
 * If the read fails we suggest nothing and the wallet decides, as before.
 */
async function suggestedFees(): Promise<{ maxFeePerGas?: bigint; maxPriorityFeePerGas?: bigint }> {
  try {
    const block = await readProvider.getBlock("latest");
    const base = block?.baseFeePerGas;
    if (base == null) return {};
    const maxFee = base * 3n + TIP;
    return { maxPriorityFeePerGas: TIP, maxFeePerGas: maxFee > MAX_FEE_FLOOR ? maxFee : MAX_FEE_FLOOR };
  } catch {
    return {};
  }
}

export async function sendTx(w: Wallet, method: string, args: unknown[]): Promise<TransactionReceipt | null> {
  const gas: bigint = await reader.getFunction(method).estimateGas(...args, { from: w.address });
  const [nonceBefore, fees] = await Promise.all([
    readProvider.getTransactionCount(w.address, "latest"),
    suggestedFees(),
  ]);
  let hash: string;
  try {
    hash = await w.signer.sendUncheckedTransaction({
      to: ADDRESS,
      data: iface.encodeFunctionData(method, args),
      gasLimit: (gas * 12n) / 10n + 50_000n,
      ...fees,
    });
  } catch (e) {
    if (isRejection(e)) throw e;
    console.warn("[hushdice] wallet returned an error after signing; checking the chain", e);
    if (await nonceAdvanced(w.address, nonceBefore, 60_000)) return null;
    throw e;
  }
  const receipt = await waitReceipt(hash);
  if (!receipt) throw new Error("Not confirmed after 3 minutes. Check the transaction in your wallet.");
  if (receipt.status !== 1) throw new Error("The transaction reverted onchain.");
  return receipt;
}

/** Create a table and return its id. */
export async function createTable(w: Wallet, bots: number, startNow: boolean): Promise<bigint> {
  const receipt = await sendTx(w, "createTable", [bots, startNow]);
  if (receipt) {
    for (const l of receipt.logs) {
      if (l.address.toLowerCase() !== ADDRESS.toLowerCase()) continue;
      const ev = iface.parseLog(l);
      if (ev?.name === "TableCreated") return BigInt(ev.args.id);
    }
  }
  // No receipt (wallet error after broadcast): the newest table hosted by this wallet is ours.
  const count = BigInt(await reader.tableCount());
  for (let id = count; id > 0n && id > count - 20n; id--) {
    const t = await reader.getTable(id);
    if (String(t[0]).toLowerCase() === w.address.toLowerCase()) return id;
  }
  throw new Error("Table created, but its number wasn't found. Check your recent tables.");
}

/**
 * The table most worth watching: the newest one in play whose turn clock is still running,
 * else the newest finished game, else simply the newest table.
 */
export async function pickTableToWatch(): Promise<bigint | null> {
  const count: bigint = await reader.tableCount();
  if (count === 0n) return null;
  const ids: bigint[] = [];
  for (let i = count; i > 0n && ids.length < 12; i--) ids.push(i);
  const tables = await Promise.all(
    ids.map((i) =>
      reader
        .getTable(i)
        .then(toTable)
        .catch(() => null),
    ),
  );
  const nowSec = Date.now() / 1000;
  const live = ids.find((_, k) => {
    const t = tables[k];
    if (!t) return false;
    if (t.phase === Phase.Revealing || t.phase === Phase.BotThinking) return true;
    return t.phase === Phase.Bidding && t.turnDeadline > nowSec;
  });
  const finished = ids.find((_, k) => tables[k]?.phase === Phase.Finished);
  return live ?? finished ?? count;
}
