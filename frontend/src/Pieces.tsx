import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";

// ───────────────────────────────────────────── 3D die

/** Pip cells (0..8 in a 3×3 grid) for each face. */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/** Cube rotation that brings `face` to the front (front=1, top=2, right=3, left=4, bottom=5, back=6). */
const TO_FRONT: Record<number, string> = {
  1: "rotateX(0deg) rotateY(0deg)",
  2: "rotateX(-90deg)",
  3: "rotateY(-90deg)",
  4: "rotateY(90deg)",
  5: "rotateX(90deg)",
  6: "rotateY(180deg)",
};

const FACE_POS: [number, string][] = [
  [1, "rotateY(0deg)"],
  [2, "rotateX(90deg)"],
  [3, "rotateY(90deg)"],
  [4, "rotateY(-90deg)"],
  [5, "rotateX(-90deg)"],
  [6, "rotateY(180deg)"],
];

export function Die3D({
  face,
  size = 52,
  hot = false,
  roll = false,
  delay = 0,
  tilt = "rotateX(-22deg) rotateY(28deg)",
  label,
}: {
  face: number;
  size?: number;
  hot?: boolean;
  /** tumble into place on mount */
  roll?: boolean;
  delay?: number;
  tilt?: string;
  label?: string;
}) {
  const start = useMemo(() => {
    const r = () => Math.round((Math.random() * 2 - 1) * 2) * 360 + Math.round(Math.random() * 180);
    return `${tilt} rotateX(${r()}deg) rotateY(${r()}deg) rotateZ(${r()}deg)`;
  }, [tilt]);
  const style = {
    "--s": `${size}px`,
    "--final": `${tilt} ${TO_FRONT[face] ?? TO_FRONT[1]}`,
    "--start": start,
    animationDelay: `${delay}ms`,
  } as CSSProperties;
  return (
    <span
      className={`die${hot ? " die--hot" : ""}`}
      style={{ "--s": `${size}px` } as CSSProperties}
      role="img"
      aria-label={label ?? `a die showing ${face}`}
    >
      <span className="die__shadow" aria-hidden="true" />
      <span className={`die__cube${roll ? " die__cube--roll" : ""}`} style={style}>
        {FACE_POS.map(([f, pos]) => (
          <span key={f} className="die__face" style={{ transform: `${pos} translateZ(calc(var(--s) / 2))` }}>
            {Array.from({ length: 9 }).map((_, i) => (
              <i key={i} className={PIPS[f].includes(i) ? "pip" : undefined} />
            ))}
          </span>
        ))}
      </span>
    </span>
  );
}

/** Flat die glyph for buttons and small UI. */
export function FlatDie({ face, size = 28 }: { face: number; size?: number }) {
  return (
    <span className="flatdie" style={{ "--s": `${size}px` } as CSSProperties} aria-hidden="true">
      {Array.from({ length: 9 }).map((_, i) => (
        <i key={i} className={PIPS[face].includes(i) ? "pip" : undefined} />
      ))}
    </span>
  );
}

// ───────────────────────────────────────────── leather cup

export function Cup({
  size = 96,
  state = "sealed",
  lifted = false,
}: {
  size?: number;
  state?: "sealed" | "thinking" | "counting" | "out";
  lifted?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const g = (n: string) => `${n}-${uid}`;
  return (
    <span className={`cup cup--${state}${lifted ? " cup--lifted" : ""}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
        <defs>
          <linearGradient id={g("cupBody")} x1="0" x2="1">
            <stop offset="0" stopColor="#3b1316" />
            <stop offset="0.35" stopColor="#7a2c2c" />
            <stop offset="0.55" stopColor="#8e3a36" />
            <stop offset="1" stopColor="#2e0e11" />
          </linearGradient>
          <linearGradient id={g("cupTop")} x1="0" x2="1">
            <stop offset="0" stopColor="#4a181b" />
            <stop offset="0.5" stopColor="#9b4540" />
            <stop offset="1" stopColor="#3a1215" />
          </linearGradient>
          <radialGradient id={g("cupBrass")} cx="0.4" cy="0.35" r="0.7">
            <stop offset="0" stopColor="#f6d58c" />
            <stop offset="1" stopColor="#9c6f28" />
          </radialGradient>
        </defs>
        <ellipse className="cup__shadow" cx="60" cy="106" rx="48" ry="8" />
        <ellipse className="cup__seam" cx="60" cy="101" rx="39" ry="7" />
        <path d="M22 99 L33 28 Q60 20 87 28 L98 99 Q60 111 22 99 Z" fill={`url(#${g("cupBody")})`} />
        <path d="M22 99 Q60 111 98 99 L96.6 90 Q60 101 23.4 90 Z" fill="#2b0c0f" opacity="0.85" />
        <path
          d="M24 94.6 Q60 106 96 94.6"
          fill="none"
          stroke="#d9a75a"
          strokeWidth="1.1"
          strokeDasharray="3 3"
          opacity="0.7"
        />
        <path
          d="M33.5 34 Q60 27 86.5 34"
          fill="none"
          stroke="#d9a75a"
          strokeWidth="1"
          strokeDasharray="3 3"
          opacity="0.55"
        />
        <ellipse cx="60" cy="28" rx="27" ry="6" fill={`url(#${g("cupTop")})`} />
        <path d="M38 30 Q44 64 36 94" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="6" fill="none" />
        <g transform="translate(60 62)">
          <circle r="9.5" fill={`url(#${g("cupBrass")})`} />
          <circle r="9.5" fill="none" stroke="#5c3d12" strokeWidth="1" />
          <circle cy="-1.8" r="2.3" fill="#3a230a" />
          <path d="M-1.4 -0.5 L1.4 -0.5 L2.2 5 L-2.2 5 Z" fill="#3a230a" />
        </g>
      </svg>
    </span>
  );
}

/** Small bone tokens showing how many dice a player still holds. */
export function DiceCount({ n, max = 5 }: { n: number; max?: number }) {
  return (
    <span className="dcount" aria-label={`${n} ${n === 1 ? "die" : "dice"}`}>
      {Array.from({ length: max }).map((_, i) => (
        <i key={i} className={i < n ? "on" : undefined} />
      ))}
    </span>
  );
}

// ───────────────────────────────────────────── encryption flourishes

const HEX = "0123456789abcdef";
const randHex = (n: number) => Array.from({ length: n }, () => HEX[(Math.random() * 16) | 0]).join("");

/** Streaming ciphertext, shown while something is being computed under encryption. */
export function Cipher({ lines = 3, width = 12 }: { lines?: number; width?: number }) {
  const [rows, setRows] = useState(() => Array.from({ length: lines }, () => randHex(width)));
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const t = setInterval(() => setRows((r) => [...r.slice(1), randHex(width)]), 110);
    return () => clearInterval(t);
  }, [width]);
  return (
    <span className="cipher" aria-hidden="true">
      {rows.map((r, i) => (
        <span key={i}>0x{r}</span>
      ))}
    </span>
  );
}

/** Rolls up to a number like a counter, then settles. */
export function Odometer({ value, onDone }: { value: number; onDone?: () => void }) {
  const [shown, setShown] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || value === 0) {
      setShown(value);
      done.current?.();
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const dur = 900 + value * 90;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - (1 - k) ** 3;
      setShown(Math.round(eased * value));
      if (k < 1) raf = requestAnimationFrame(step);
      else done.current?.();
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="odometer">{shown}</span>;
}

/** Brand mark: a cup seen from above. */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="14" fill="#7a2c2c" />
      <circle cx="16" cy="16" r="14" fill="none" stroke="#d9a75a" strokeWidth="1.4" strokeDasharray="2.6 2.2" />
      <circle cx="16" cy="16" r="8.5" fill="#5b1e21" />
      <circle cx="16" cy="16" r="8.5" fill="none" stroke="#6fe3da" strokeWidth="1.2" opacity="0.9" />
      <circle cx="16" cy="14.6" r="1.7" fill="#f1d08c" />
      <path d="M15 15.4h2l.7 4h-3.4z" fill="#f1d08c" />
    </svg>
  );
}
