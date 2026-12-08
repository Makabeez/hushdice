import { createInstance, initSDK, SepoliaConfig, type FhevmInstance } from "@zama-fhe/relayer-sdk/bundle";
import type { JsonRpcSigner } from "ethers";
import { ADDRESS, READ_RPC } from "./chain";

let instance: Promise<FhevmInstance> | null = null;

export function fhe(): Promise<FhevmInstance> {
  instance ??= (async () => {
    await initSDK();
    // Read RPC, not the wallet: the SDK makes several eth_calls that wallets tend to throttle.
    return createInstance({ ...SepoliaConfig, network: READ_RPC });
  })().catch((e) => {
    instance = null; // a failed init must not be cached forever
    throw e;
  });
  return instance;
}

type DecryptSession = {
  publicKey: string;
  privateKey: string;
  signature: string;
  start: number;
  days: number;
  user: string;
};

const SESSION_KEY = (user: string) => `hushdice:decrypt:${ADDRESS}:${user.toLowerCase()}`;

/** One signature per day lets you peek at every hand you're dealt. No gas. */
async function session(signer: JsonRpcSigner): Promise<DecryptSession> {
  const user = await signer.getAddress();
  try {
    const cached = sessionStorage.getItem(SESSION_KEY(user));
    if (cached) {
      const s = JSON.parse(cached) as DecryptSession;
      if (Date.now() / 1000 < s.start + s.days * 86400 - 600) return s;
    }
  } catch {
    /* storage unavailable: just sign again */
  }
  const sdk = await fhe();
  const { publicKey, privateKey } = sdk.generateKeypair();
  const start = Math.floor(Date.now() / 1000);
  const days = 1;
  const eip712 = sdk.createEIP712(publicKey, [ADDRESS], start, days);
  const signature = await signer.signTypedData(
    eip712.domain,
    { UserDecryptRequestVerification: [...eip712.types.UserDecryptRequestVerification] },
    eip712.message,
  );
  const s = { publicKey, privateKey, signature, start, days, user };
  try {
    sessionStorage.setItem(SESSION_KEY(user), JSON.stringify(s));
  } catch {
    /* fine */
  }
  return s;
}

export function hasDecryptSession(user: string): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY(user)) !== null;
  } catch {
    return false;
  }
}

/** Decrypt your own dice. Returns face values 1..6. */
export async function decryptHand(signer: JsonRpcSigner, handles: string[]): Promise<number[]> {
  if (handles.length === 0) return [];
  const s = await session(signer);
  const sdk = await fhe();
  const clear = await sdk.userDecrypt(
    handles.map((handle) => ({ handle, contractAddress: ADDRESS })),
    s.privateKey,
    s.publicKey,
    s.signature.replace(/^0x/, ""),
    [ADDRESS],
    s.user,
    s.start,
    s.days,
  );
  return handles.map((h) => Number((clear as Record<string, bigint | number>)[h]) + 1);
}

/** Public decryption of a pending count / bot decision, with the KMS proof the contract checks. */
export async function publicReveal(handle: string): Promise<{ value: number; proof: string }> {
  const sdk = await fhe();
  const { clearValues, decryptionProof } = await sdk.publicDecrypt([handle]);
  return { value: Number((clearValues as Record<string, bigint | number>)[handle]), proof: decryptionProof };
}
