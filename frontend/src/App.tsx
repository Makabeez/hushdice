import { useCallback, useEffect, useState } from "react";
import { ADDRESS, connectWallet, explain, pickTableToWatch, short, type Wallet } from "./chain";
import { Lobby } from "./Lobby";
import { TableView } from "./TableView";
import { Cup, Die3D, Mark } from "./Pieces";
import { isMuted, setMuted } from "./sfx";

function tableFromHash(): bigint | null {
  const m = window.location.hash.match(/^#\/t\/(\d+)$/);
  return m ? BigInt(m[1]) : null;
}

export default function App() {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [muted, setMutedState] = useState(isMuted());
  const [tableId, setTableId] = useState<bigint | null>(tableFromHash());

  useEffect(() => {
    const onHash = () => setTableId(tableFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    const reset = () => setWallet(null);
    window.ethereum?.on?.("accountsChanged", reset);
    window.ethereum?.on?.("chainChanged", reset);
    return () => {
      window.ethereum?.removeListener?.("accountsChanged", reset);
      window.ethereum?.removeListener?.("chainChanged", reset);
    };
  }, []);

  const connect = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setWallet(await connectWallet());
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const open = (id: bigint) => {
    window.location.hash = `#/t/${id}`;
  };

  if (!ADDRESS) {
    return (
      <main className="room room--center">
        <p className="muted">Set VITE_HUSHDICE_ADDRESS in frontend/.env to the deployed contract, then restart.</p>
      </main>
    );
  }

  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="#/" aria-label="HushDice home">
          <Mark size={30} />
          <span>HushDice</span>
        </a>
        <div className="topbar__right">
          <button
            className="iconbtn"
            onClick={() => {
              setMuted(!muted);
              setMutedState(!muted);
            }}
            aria-pressed={!muted}
            title={muted ? "Sound off" : "Sound on"}
          >
            {muted ? "Sound off" : "Sound on"}
          </button>
          {wallet ? (
            <span className="chip">
              <i className="chip__dot" aria-hidden="true" />
              {short(wallet.address)} · Sepolia
            </span>
          ) : (
            <button className="btn btn--ghost btn--sm" onClick={connect} disabled={busy}>
              {busy ? "Connecting…" : "Connect wallet"}
            </button>
          )}
        </div>
      </header>

      {error && (
        <p className="toast toast--top" role="alert">
          {error}
        </p>
      )}

      {tableId ? (
        <TableView
          wallet={wallet}
          id={tableId}
          onLeave={() => (window.location.hash = "#/")}
          onOpen={open}
          onConnect={connect}
        />
      ) : !wallet ? (
        <Landing onConnect={connect} busy={busy} onWatch={open} />
      ) : (
        <Lobby wallet={wallet} onOpen={open} />
      )}

      <footer className="foot">
        <span>Every die is rolled, held and counted under fully homomorphic encryption, on the Zama Protocol.</span>
        <a href={`https://sepolia.etherscan.io/address/${ADDRESS}#code`} target="_blank" rel="noreferrer">
          Contract {short(ADDRESS)} on Sepolia
        </a>
        <span className="foot__disclaimer">This project is not audited, endorsed or operated by Zama. Use at your own risk.</span>
      </footer>
    </div>
  );
}

function Landing({
  onConnect,
  busy,
  onWatch,
}: {
  onConnect: () => void;
  busy: boolean;
  onWatch: (id: bigint) => void;
}) {
  const [finding, setFinding] = useState(false);
  const watchLatest = async () => {
    setFinding(true);
    try {
      const n = await pickTableToWatch();
      if (n) onWatch(n);
    } catch {
      /* read RPC hiccup: the button stays, try again */
    } finally {
      setFinding(false);
    }
  };
  return (
    <main className="landing">
      <section className="hero">
        <div className="hero__copy">
          <h1 className="hero__title">Liar's Dice where nobody ever sees your hand.</h1>
          <p className="hero__lede">
            Your dice are rolled onchain and stay encrypted. Only you can lift your cup. When someone calls liar, the
            chain counts every hand in secret and reveals a single number. Not the dice. Not after the game. Not ever.
          </p>
          <div className="hero__cta">
            <button className="btn btn--brass btn--big" onClick={onConnect} disabled={busy}>
              {busy ? "Connecting…" : "Connect wallet to play"}
            </button>
            <button className="btn btn--ghost btn--big" onClick={watchLatest} disabled={finding}>
              {finding ? "Finding a table…" : "Watch a live table"}
            </button>
          </div>
          <p className="hero__note">
            Free on Sepolia testnet. Solo against blind bots, or with friends. Watching needs no wallet.
          </p>
        </div>

        <div className="hero__scene" aria-hidden="true">
          <div className="minitable">
            <div className="minitable__felt" />
            <span className="mt mt--a">
              <Cup size={84} />
            </span>
            <span className="mt mt--b">
              <Cup size={84} state="thinking" />
            </span>
            <span className="mt mt--c">
              <Cup size={84} />
            </span>
            <div className="mt-claim">
              <span className="mt-claim__qty">7</span>
              <span className="mt-claim__x">×</span>
              <Die3D face={5} size={50} />
            </div>
            <div className="mt-hand">
              {[5, 1, 3, 5, 6].map((f, i) => (
                <Die3D key={i} face={f} size={42} roll delay={300 + i * 90} hot={f === 5 || f === 1} />
              ))}
            </div>
            <span className="mt-mine">
              <Cup size={104} />
            </span>
          </div>
        </div>
      </section>

      <section className="steps" aria-label="How a round plays">
        <h2>How a round plays</h2>
        <ol>
          <li>
            <strong>Roll</strong>
            <p>
              Five dice each, rolled with onchain FHE randomness and sealed under your cup. Lift yours with a free
              signature.
            </p>
          </li>
          <li>
            <strong>Bluff</strong>
            <p>Bid how many dice on the whole table show a face. Ones are wild. Each bid must beat the last.</p>
          </li>
          <li>
            <strong>Call</strong>
            <p>
              Shout liar. The contract counts every hand under encryption and reveals one number. Wrong side loses a
              die.
            </p>
          </li>
        </ol>
      </section>
    </main>
  );
}
