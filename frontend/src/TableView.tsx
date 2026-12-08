import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toBeHex, zeroPadValue, type Log } from "ethers";
import {
  ADDRESS,
  createTable,
  explain,
  reader,
  readProvider,
  sendTx,
  FACE_NAMES,
  iface,
  Phase,
  short,
  toSeats,
  toTable,
  type SeatState,
  type TableState,
  type Wallet,
} from "./chain";
import { decryptHand, hasDecryptSession, publicReveal } from "./fhe";
import { Cipher, Cup, DiceCount, Die3D, FlatDie, Odometer } from "./Pieces";
import { bidOdds, matches, oddsWord } from "./odds";
import { sfx } from "./sfx";
import { rememberTable } from "./Lobby";

const POLL_MS = 2500;
const SELF_REVEAL_AFTER_MS = 45_000; // the keeper normally resolves in one block (~12 s)
const CHUNK_BLOCKS = 10_000; // public RPCs cap eth_getLogs ranges
const MAX_CHUNKS = 8; // ~11 days of Sepolia blocks
const CREATED_TOPIC = iface.getEvent("TableCreated")!.topicHash;

/**
 * A table's full event history, newest chunk first, stopping at its TableCreated event.
 * Load-balanced public RPCs sometimes route to a pruned node, so each chunk gets a few tries;
 * a chunk that still fails is skipped rather than blocking the table from loading.
 */
async function tableHistory(id: bigint, latest: number): Promise<Log[]> {
  const topics = [null, zeroPadValue(toBeHex(id), 32)];
  const chunks: Log[][] = [];
  for (let i = 0, to = latest; i < MAX_CHUNKS && to > 0; i++, to -= CHUNK_BLOCKS) {
    const fromBlock = Math.max(0, to - CHUNK_BLOCKS + 1);
    let got: Log[] | null = null;
    for (let attempt = 0; attempt < 3 && !got; attempt++) {
      try {
        got = await readProvider.getLogs({ address: ADDRESS, topics, fromBlock, toBlock: to });
      } catch {
        /* try another node */
      }
    }
    if (got) {
      chunks.unshift(got);
      if (got.some((l) => l.topics[0] === CREATED_TOPIC)) break;
    }
  }
  return chunks.flat();
}

type Entry = { key: string; text: string; tone?: "bid" | "call" | "result" | "quiet" };
type Reveal = { qty: number; face: number; count: number; loserName: string; bidHeld: boolean };

export function TableView({
  wallet,
  id,
  onLeave,
  onOpen,
  onConnect,
}: {
  /** null = watching without a wallet: everything public is shown, nothing can be signed */
  wallet: Wallet | null;
  id: bigint;
  onLeave: () => void;
  onOpen: (id: bigint) => void;
  onConnect: () => void;
}) {
  const [table, setTable] = useState<TableState | null>(null);
  const [seats, setSeats] = useState<SeatState[]>([]);
  const [hand, setHand] = useState<number[] | null>(null);
  const [handKey, setHandKey] = useState("");
  const [log, setLog] = useState<Entry[]>([]);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [face, setFace] = useState(2);
  const [now, setNow] = useState(Date.now());
  const [netTrouble, setNetTrouble] = useState(false);
  const [pendingSince, setPendingSince] = useState<{ handle: string; at: number } | null>(null);

  const lastBlock = useRef<number | null>(null);
  const refreshing = useRef(false);
  const seatsRef = useRef<SeatState[]>([]);
  const me = wallet?.address.toLowerCase() ?? "";
  const watching = !wallet;

  const mySeat = useMemo(
    () => (me ? seats.findIndex((s) => !s.bot && s.player.toLowerCase() === me) : -1),
    [seats, me],
  );
  seatsRef.current = seats;

  const nameOf = useCallback(
    (seatIdx: number, list: SeatState[] = seatsRef.current) => {
      const s = list[seatIdx];
      if (!s) return `Seat ${seatIdx + 1}`;
      if (me && !s.bot && s.player.toLowerCase() === me) return "You";
      if (s.bot) return `Blind bot ${list.slice(0, seatIdx + 1).filter((x) => x.bot).length}`;
      return short(s.player);
    },
    [me],
  );

  // ───────────────────────── polling: state + event history
  const refresh = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      await refreshOnce();
    } finally {
      refreshing.current = false;
    }
    async function refreshOnce() {
      const [t, s] = await Promise.all([reader.getTable(id), reader.getSeats(id)]);
      const nextTable = toTable(t);
      const nextSeats = toSeats(s);
      seatsRef.current = nextSeats;
      setTable(nextTable);
      setSeats(nextSeats);

      const latest = await readProvider.getBlockNumber();
      const initial = lastBlock.current === null;
      const topics = [null, zeroPadValue(toBeHex(id), 32)];
      let logs: Log[];
      if (initial) {
        logs = await tableHistory(id, latest);
      } else {
        const from = lastBlock.current! + 1;
        if (from > latest) return;
        try {
          logs = await readProvider.getLogs({ address: ADDRESS, topics, fromBlock: from, toBlock: latest });
        } catch {
          // Load-balanced RPCs can report a block one node hasn't indexed yet ("header not found").
          // Keep lastBlock where it is and pick these logs up on the next poll.
          return;
        }
      }
      lastBlock.current = latest;

      const entries: Entry[] = [];
      let newest: Reveal | null = null;
      for (const l of logs) {
        const ev = iface.parseLog(l);
        if (!ev) continue;
        const a = ev.args;
        const key = `${l.transactionHash}:${l.index}`;
        switch (ev.name) {
          case "RoundStarted":
            entries.push({
              key,
              text: `Round ${a.round} — ${a.totalDice} dice on the table, all sealed.`,
              tone: "quiet",
            });
            break;
          case "BidPlaced":
            entries.push({
              key,
              text: `${nameOf(Number(a.seat), nextSeats)} bid ${a.qty} × ${FACE_NAMES[Number(a.face)]}`,
              tone: "bid",
            });
            break;
          case "LiarCalled":
            entries.push({
              key,
              text: `${nameOf(Number(a.challenger), nextSeats)} called liar. Counting under encryption…`,
              tone: "call",
            });
            break;
          case "BotThinking":
            entries.push({
              key,
              text: `${nameOf(Number(a.seat), nextSeats)} is weighing its sealed dice…`,
              tone: "quiet",
            });
            break;
          case "ChallengeResolved": {
            const loser = nameOf(Number(a.loser), nextSeats);
            const bidHeld = Number(a.count) >= Number(a.qty);
            entries.push({
              key,
              text: `${nameOf(Number(a.challenger), nextSeats)} challenged ${a.qty} × ${FACE_NAMES[Number(a.face)]}. The table had ${a.count}. ${loser} lost a die.`,
              tone: "result",
            });
            newest = { qty: Number(a.qty), face: Number(a.face), count: Number(a.count), loserName: loser, bidHeld };
            break;
          }
          case "TimedOut":
            entries.push({
              key,
              text: `${nameOf(Number(a.seat), nextSeats)} ran out of time and lost a die.`,
              tone: "result",
            });
            break;
          case "Eliminated":
            entries.push({ key, text: `${nameOf(Number(a.seat), nextSeats)} is out of dice.`, tone: "quiet" });
            break;
          case "GameFinished":
            entries.push({ key, text: `${nameOf(Number(a.winner), nextSeats)} won the game.`, tone: "result" });
            break;
          case "SeatTaken":
            entries.push({ key, text: `${nameOf(Number(a.seat), nextSeats)} sat down.`, tone: "quiet" });
            break;
        }
      }
      if (entries.length) {
        setLog((prev) => {
          const seen = new Set(prev.map((e) => e.key));
          return [...entries.filter((e) => !seen.has(e.key)).reverse(), ...prev].slice(0, 80);
        });
      }
      if (!initial) {
        for (const e of entries) {
          if (e.tone === "bid") sfx.tick();
          if (e.tone === "call") sfx.thud();
        }
      }
      if (newest && !initial) setReveal(newest);
    }
  }, [id, nameOf]);

  useEffect(() => {
    rememberTable(id);
    lastBlock.current = null;
    setLog([]);
    setHand(null);
    setHandKey("");
    let alive = true;
    let failures = 0;
    const loop = async () => {
      try {
        await refresh();
        failures = 0;
        if (alive) setNetTrouble(false);
      } catch {
        // Transient RPC errors while polling are not the player's problem: retry quietly.
        failures += 1;
        if (alive && failures >= 3) setNetTrouble(true);
      }
    };
    void loop();
    const t = setInterval(loop, POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive = false;
      clearInterval(t);
      clearInterval(clock);
    };
  }, [id, refresh]);

  useEffect(() => {
    if (!reveal) return;
    const t = setTimeout(() => setReveal(null), 7000);
    return () => clearTimeout(t);
  }, [reveal]);

  // ───────────────────────── my hand
  const myDice = mySeat >= 0 ? seats[mySeat].dice : 0;
  const liveRound = table && table.phase >= Phase.Bidding && table.phase <= Phase.BotThinking;
  const wantKey = liveRound && myDice > 0 ? `${table!.round}:${myDice}` : "";

  const peek = useCallback(async () => {
    if (!wantKey || !wallet) return;
    setBusy("peek");
    setError(null);
    try {
      const mock = import.meta.env.DEV ? new URLSearchParams(window.location.search).get("mockhand") : null;
      if (mock) {
        setHand(mock.split("").map(Number).slice(0, myDice));
      } else {
        const handles: string[] = await reader.getDice(id, mySeat);
        setHand(await decryptHand(wallet.signer, handles.map(String)));
      }
      setHandKey(wantKey);
      sfx.roll();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }, [wallet, id, mySeat, wantKey, myDice]);

  useEffect(() => {
    if (wantKey && wantKey !== handKey) {
      setHand(null);
      if (wallet && hasDecryptSession(wallet.address) && busy !== "peek") void peek();
    }
  }, [wantKey, handKey, wallet, peek, busy]);

  // ───────────────────────── pending public decryptions
  const pending =
    table && (table.phase === Phase.Revealing || table.phase === Phase.BotThinking) ? table.pending : null;
  useEffect(() => {
    if (!pending) setPendingSince(null);
    else if (pendingSince?.handle !== pending) setPendingSince({ handle: pending, at: Date.now() });
  }, [pending, pendingSince]);
  const canSelfReveal = !!pendingSince && now - pendingSince.at > SELF_REVEAL_AFTER_MS;

  // ───────────────────────── bid defaults
  const total = seats.reduce((n, s) => n + s.dice, 0);
  useEffect(() => {
    if (!table) return;
    if (table.bidQty === 0) {
      setQty(1);
      setFace(2);
    } else if (table.bidFace < 6) {
      setQty(table.bidQty);
      setFace(table.bidFace + 1);
    } else {
      setQty(table.bidQty + 1);
      setFace(2);
    }
  }, [table?.round, table?.bidQty, table?.bidFace]);

  const bidValid =
    !!table &&
    face >= 2 &&
    face <= 6 &&
    qty >= 1 &&
    qty <= total &&
    (table.bidQty === 0 || qty > table.bidQty || (qty === table.bidQty && face > table.bidFace));

  // ───────────────────────── actions
  async function act(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
      // The move is done. A failed refresh here is a read hiccup, not the player's problem:
      // polling catches up a moment later.
      await refresh().catch(() => undefined);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function selfReveal() {
    if (!table || !wallet) return;
    const phase = table.phase;
    await act("reveal", async () => {
      const { value, proof } = await publicReveal(table.pending);
      return sendTx(wallet, phase === Phase.Revealing ? "resolveChallenge" : "resolveBot", [id, value, proof]);
    });
  }

  // ───────────────────────── render
  if (!table)
    return (
      <main className="room room--center">
        <p className="muted">Pulling up a chair at table #{id.toString()}…</p>
      </main>
    );
  if (table.phase === Phase.None) {
    return (
      <main className="room room--center">
        <p className="muted">Table #{id.toString()} doesn't exist yet.</p>
        <button className="btn btn--ghost" onClick={onLeave}>
          Back to the lobby
        </button>
      </main>
    );
  }

  const myTurn = table.phase === Phase.Bidding && table.turn === mySeat;
  const turnSeat = seats[table.turn];
  const deadlineLeft = Math.max(0, table.turnDeadline * 1000 - now);
  const timedOut = table.phase === Phase.Bidding && turnSeat && !turnSeat.bot && deadlineLeft === 0;
  const isHost = table.host.toLowerCase() === me;
  const botCount = seats.filter((s) => s.bot).length;

  const order = mySeat >= 0 ? seats.map((_, i) => (mySeat + i) % seats.length) : seats.map((_, i) => i);
  const layout =
    seats.length <= 1
      ? ["south"]
      : seats.length === 2
        ? ["south", "north"]
        : seats.length === 3
          ? ["south", "west", "east"]
          : ["south", "west", "north", "east"];

  const handKnown = !!hand && handKey === wantKey;
  const liveOdds = handKnown && table.bidQty > 0 ? bidOdds(hand!, table.bidQty, table.bidFace, total) : null;
  const myOdds = handKnown && bidValid ? bidOdds(hand!, qty, face, total) : null;

  // One status line that always says what the table is waiting for.
  let status: { text: string; tone: "you" | "cipher" | "wait" | "done" } | null = null;
  if (table.phase === Phase.Lobby) status = { text: `Waiting for players · ${seats.length}/4 seated`, tone: "wait" };
  else if (table.phase === Phase.BotThinking)
    status = { text: `${nameOf(table.turn)} is weighing its sealed dice under encryption`, tone: "cipher" };
  else if (table.phase === Phase.Revealing)
    status = { text: "Counting every hand under encryption. No cup is lifted.", tone: "cipher" };
  else if (table.phase === Phase.Finished)
    status = {
      text:
        table.winner === mySeat ? "You won. Not one hand was ever revealed." : `${nameOf(table.winner)} won the game`,
      tone: "done",
    };
  else if (myTurn)
    status = {
      text: table.bidQty === 0 ? "Your move. Open the bidding." : "Your move. Raise, or call it a lie.",
      tone: "you",
    };
  else if (turnSeat && timedOut)
    status = {
      text: `${nameOf(table.turn)} ran out of time. Anyone seated can make them forfeit a die.`,
      tone: "wait",
    };
  else if (turnSeat)
    status = {
      text: `Waiting for ${nameOf(table.turn)}${!turnSeat.bot ? ` · ${Math.ceil(deadlineLeft / 1000)}s` : ""}`,
      tone: "wait",
    };

  return (
    <main className="room">
      <div className="room__bar">
        <button className="link" onClick={onLeave}>
          ← Lobby
        </button>
        <span className="room__meta">
          Table #{id.toString()}
          {table.round > 0 && <> · Round {table.round}</>} · {total} dice in play
          {watching && <span className="room__watch">Watching · no wallet</span>}
        </span>
      </div>

      <section className={`stage stage--${seats.length}`} aria-label="Game table">
        <div className="stage__lamp" aria-hidden="true" />
        <div className="tabletop" aria-hidden="true">
          <div className="tabletop__felt" />
        </div>

        {order.map((seatIdx, pos) => {
          const s = seats[seatIdx];
          const mine = seatIdx === mySeat;
          const active = table.phase === Phase.Bidding && table.turn === seatIdx;
          const thinking = table.phase === Phase.BotThinking && table.turn === seatIdx;
          const out = s.dice === 0;
          const winner = table.phase === Phase.Finished && table.winner === seatIdx;
          const cupState = out
            ? "out"
            : thinking
              ? "thinking"
              : table.phase === Phase.Revealing
                ? "counting"
                : "sealed";
          return (
            <div
              key={seatIdx}
              className={`seat seat--${layout[pos]}${mine ? " seat--mine" : ""}${active || thinking ? " is-turn" : ""}${out ? " is-out" : ""}${winner ? " is-winner" : ""}`}
            >
              {mine && liveRound && myDice > 0 ? (
                <div className={`mine${handKnown ? " mine--open" : ""}`}>
                  <div className="mine__dice">
                    {handKnown &&
                      hand!.map((f, i) => (
                        <Die3D
                          key={`${handKey}-${i}`}
                          face={f}
                          size={50}
                          roll
                          delay={i * 70}
                          hot={table.bidFace > 0 && (f === table.bidFace || f === 1)}
                        />
                      ))}
                  </div>
                  <span className="mine__cup">
                    <Cup size={118} state={cupState} lifted={handKnown} />
                  </span>
                  {!handKnown && (
                    <button className="btn btn--lift" onClick={peek} disabled={busy === "peek"}>
                      {busy === "peek" ? "Lifting your cup…" : "Lift your cup"}
                      <small>
                        {busy === "peek"
                          ? "Decrypting your dice for your eyes only"
                          : "Free signature · only you can see"}
                      </small>
                    </button>
                  )}
                </div>
              ) : (
                <div className="seat__cup">
                  <Cup size={mine ? 118 : 92} state={cupState} />
                  {thinking && <Cipher lines={3} width={10} />}
                </div>
              )}
              <div className="seat__plate">
                <span className="seat__name">
                  {nameOf(seatIdx)}
                  {s.bot && <em>blind</em>}
                </span>
                <DiceCount n={s.dice} />
              </div>
            </div>
          );
        })}

        <div className="center" aria-live="polite">
          {table.bidQty > 0 && table.phase !== Phase.Lobby && table.phase !== Phase.Finished ? (
            <div className="bid">
              <span className="bid__by">{nameOf(table.bidder)} bid</span>
              <div className="bid__claim">
                <span className="bid__qty">{table.bidQty}</span>
                <span className="bid__x">×</span>
                <Die3D key={`${table.bidQty}-${table.bidFace}`} face={table.bidFace} size={58} roll />
              </div>
              {liveOdds !== null && table.phase === Phase.Bidding && (
                <span className={`read read--${liveOdds >= 0.5 ? "true" : "lie"}`}>
                  Your read: {Math.round(liveOdds * 100)}% · {oddsWord(liveOdds)}
                </span>
              )}
            </div>
          ) : table.phase === Phase.Finished ? (
            <div className="bid bid--final">
              <span className="bid__by">Game over</span>
              <span className="center__big">
                {table.winner === mySeat ? "You win" : `${nameOf(table.winner)} wins`}
              </span>
            </div>
          ) : table.phase === Phase.Bidding ? (
            <div className="bid bid--empty">
              <span className="bid__by">Round {table.round}</span>
              <span className="center__big">No bid yet</span>
            </div>
          ) : null}
        </div>

        {reveal && <RevealScene reveal={reveal} onClose={() => setReveal(null)} />}
      </section>

      {status && (
        <p className={`status status--${status.tone}`} role="status">
          {status.tone === "cipher" && <span className="status__pulse" aria-hidden="true" />}
          {status.text}
          {pending && canSelfReveal && wallet && (
            <button className="link" disabled={busy === "reveal"} onClick={selfReveal}>
              {busy === "reveal" ? "Revealing…" : "Taking long? Reveal it yourself"}
            </button>
          )}
          {timedOut && mySeat >= 0 && !myTurn && (
            <button
              className="link"
              onClick={() => wallet && act("timeout", () => sendTx(wallet, "claimTimeout", [id]))}
            >
              Time's up: make them forfeit a die
            </button>
          )}
        </p>
      )}

      {/* ───────── action dock */}
      <section className="dock" aria-label="Your actions">
        {myTurn && (
          <div className="dock__bid">
            <div className="qty" aria-label="How many dice">
              <button
                className="qty__btn"
                onClick={() => setQty((q) => Math.max(Math.max(1, table.bidQty), q - 1))}
                aria-label="Fewer"
                disabled={!!busy}
              >
                −
              </button>
              <output className="qty__val">{qty}</output>
              <button
                className="qty__btn"
                onClick={() => setQty((q) => Math.min(total, q + 1))}
                aria-label="More"
                disabled={!!busy}
              >
                +
              </button>
            </div>
            <span className="dock__x" aria-hidden="true">
              ×
            </span>
            <div className="faces" role="radiogroup" aria-label="Which face">
              {[2, 3, 4, 5, 6].map((f) => {
                const disabled = !!busy || (table.bidQty > 0 && qty === table.bidQty && f <= table.bidFace);
                return (
                  <button
                    key={f}
                    role="radio"
                    aria-checked={face === f}
                    aria-label={`${FACE_NAMES[f]}`}
                    className={`facepick${face === f ? " is-on" : ""}`}
                    disabled={disabled}
                    onClick={() => setFace(f)}
                  >
                    <FlatDie face={f} size={34} />
                    {handKnown && <small>{matches(hand!, f)}</small>}
                  </button>
                );
              })}
            </div>
            <div className="dock__go">
              <button
                className="btn btn--brass"
                disabled={!bidValid || !!busy}
                onClick={() => wallet && act("bid", () => sendTx(wallet, "bid", [id, qty, face]))}
              >
                {busy === "bid" ? "Placing bid…" : `Bid ${qty} × ${FACE_NAMES[face]}`}
              </button>
              {table.bidQty > 0 && (
                <button
                  className="btn btn--liar"
                  disabled={!!busy}
                  onClick={() => wallet && act("liar", () => sendTx(wallet, "callLiar", [id]))}
                >
                  {busy === "liar" ? "Calling…" : "Liar!"}
                </button>
              )}
            </div>
            {myOdds !== null && (
              <p className="dock__hint">
                Your bid is {oddsWord(myOdds)} ({Math.round(myOdds * 100)}%), counting your {matches(hand!, face)}{" "}
                matching {matches(hand!, face) === 1 ? "die" : "dice"}.
              </p>
            )}
            {!handKnown && <p className="dock__hint">Lift your cup first to see the odds from your own hand.</p>}
          </div>
        )}

        {watching && liveRound && (
          <div className="dock__go dock__watch">
            <p className="dock__hint">
              You're watching. Every cup is sealed for you too: bids and the counted totals are all anyone outside a cup
              ever sees.
            </p>
            <button className="btn btn--brass" onClick={onConnect}>
              Connect wallet to play your own
            </button>
          </div>
        )}

        {table.phase === Phase.Lobby && (
          <div className="dock__go">
            {mySeat < 0 && (
              <button
                className="btn btn--brass"
                disabled={!!busy || seats.length >= 4}
                onClick={() => (wallet ? act("join", () => sendTx(wallet, "join", [id])) : onConnect())}
              >
                {wallet ? "Take a seat" : "Connect wallet to sit down"}
              </button>
            )}
            {isHost && (
              <>
                <button
                  className="btn btn--ghost"
                  disabled={!!busy || seats.length >= 4}
                  onClick={() => wallet && act("bot", () => sendTx(wallet, "addBot", [id]))}
                >
                  Add a blind bot
                </button>
                <button
                  className="btn btn--brass"
                  disabled={!!busy || seats.length < 2}
                  onClick={() => wallet && act("start", () => sendTx(wallet, "start", [id]))}
                >
                  {busy === "start" ? "Rolling…" : "Start the game"}
                </button>
              </>
            )}
            <button className="link" onClick={() => navigator.clipboard?.writeText(window.location.href)}>
              Copy invite link
            </button>
          </div>
        )}

        {table.phase === Phase.Finished && (
          <div className="dock__go">
            <button
              className="btn btn--brass"
              disabled={!!busy}
              onClick={async () => {
                if (!wallet) return onConnect();
                setBusy("again");
                try {
                  onOpen(await createTable(wallet, Math.max(1, botCount), true));
                } catch (e) {
                  setError(explain(e));
                } finally {
                  setBusy(null);
                }
              }}
            >
              {busy === "again" ? "Rolling…" : wallet ? "Play again" : "Connect wallet to play"}
            </button>
            <button className="btn btn--ghost" onClick={onLeave}>
              Back to the lobby
            </button>
          </div>
        )}

        {error && (
          <p className="toast" role="alert">
            {error}
          </p>
        )}
        {netTrouble && <p className="muted">Reconnecting to Sepolia…</p>}
      </section>

      <aside className="talk" aria-label="Table talk">
        <h3>Table talk</h3>
        <ol>
          {log.map((e) => (
            <li key={e.key} className={`talk__line talk__line--${e.tone ?? "quiet"}`}>
              {e.text}
            </li>
          ))}
        </ol>
      </aside>
    </main>
  );
}

function RevealScene({ reveal, onClose }: { reveal: Reveal; onClose: () => void }) {
  const [landed, setLanded] = useState(false);
  return (
    <div className="reveal" role="dialog" aria-label="Count revealed" onClick={onClose}>
      <span className="reveal__eyebrow">The chain counted every hand</span>
      <div className="reveal__count">
        <Odometer
          value={reveal.count}
          onDone={() => {
            setLanded(true);
            sfx.chime(!reveal.bidHeld);
          }}
        />
        <span className="reveal__face">
          <FlatDie face={reveal.face} size={40} />
          <small>{FACE_NAMES[reveal.face]}, ones wild</small>
        </span>
      </div>
      <div className={`reveal__verdict${landed ? " is-in" : ""}`}>
        <strong>{reveal.bidHeld ? "The bid held." : "Liar caught."}</strong>
        <span>
          Bid was {reveal.qty}. {reveal.loserName} {reveal.loserName === "You" ? "lose" : "loses"} a die.
        </span>
      </div>
      <p className="reveal__foot">One number left the chain. Every cup stayed down.</p>
    </div>
  );
}
