import { useEffect, useState } from "react";
import { createTable, explain, sendTx, type Wallet } from "./chain";
import { Cup } from "./Pieces";

const RECENT_KEY = "hushdice:recent";

export function rememberTable(id: bigint) {
  try {
    const list: string[] = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    const next = [id.toString(), ...list.filter((x) => x !== id.toString())].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}

function recentTables(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function Lobby({ wallet, onOpen }: { wallet: Wallet; onOpen: (id: bigint) => void }) {
  const [bots, setBots] = useState(2);
  const [joinId, setJoinId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => setRecent(recentTables()), []);

  async function create(botCount: number, startNow: boolean, label: string) {
    setBusy(label);
    setError(null);
    try {
      const id = await createTable(wallet, botCount, startNow);
      rememberTable(id);
      onOpen(id);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function join() {
    if (!/^\d+$/.test(joinId)) return setError("Enter a table number.");
    setBusy("join");
    setError(null);
    try {
      await sendTx(wallet, "join", [BigInt(joinId)]);
      rememberTable(BigInt(joinId));
      onOpen(BigInt(joinId));
    } catch (e) {
      const msg = explain(e);
      // Already seated? Just go to the table.
      if (msg.includes("already")) onOpen(BigInt(joinId));
      else setError(msg);
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="lobby">
      <section className="lobby__solo">
        <h2>Against blind bots</h2>
        <p>
          Their dice are sealed from everyone, the people who deployed them included. They decide whether to call you a
          liar by reasoning over their own dice under encryption.
        </p>
        <div className="botpick" role="radiogroup" aria-label="How many bots">
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={bots === n}
              className={`botpick__opt${bots === n ? " is-on" : ""}`}
              onClick={() => setBots(n)}
            >
              <span className="botpick__cups" aria-hidden="true">
                {Array.from({ length: n }).map((_, i) => (
                  <Cup key={i} size={44} />
                ))}
              </span>
              {n} {n === 1 ? "bot" : "bots"}
            </button>
          ))}
        </div>
        <button className="btn btn--brass btn--big" disabled={!!busy} onClick={() => create(bots, true, "solo")}>
          {busy === "solo" ? "Rolling your dice…" : "Roll the dice"}
        </button>
      </section>

      <section className="lobby__friends">
        <h2>With friends</h2>
        <p>Open a private table, send the link, and start when everyone's seated. Up to four players.</p>
        <button className="btn btn--ghost" disabled={!!busy} onClick={() => create(0, false, "open")}>
          {busy === "open" ? "Opening…" : "Open a table"}
        </button>
        <form
          className="join"
          onSubmit={(e) => {
            e.preventDefault();
            void join();
          }}
        >
          <label htmlFor="join-id">Join table number</label>
          <div className="join__row">
            <input
              id="join-id"
              inputMode="numeric"
              value={joinId}
              onChange={(e) => setJoinId(e.target.value.trim())}
              placeholder="12"
            />
            <button className="btn btn--ghost" disabled={!!busy} type="submit">
              {busy === "join" ? "Joining…" : "Join"}
            </button>
          </div>
        </form>
        {recent.length > 0 && (
          <div className="recent">
            <span>Your tables</span>
            <div className="recent__list">
              {recent.map((id) => (
                <a key={id} href={`#/t/${id}`}>
                  #{id}
                </a>
              ))}
            </div>
          </div>
        )}
      </section>

      {error && (
        <p className="toast" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}
