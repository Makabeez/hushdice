/**
 * Your read on a bid, from the only dice you can see: your own.
 * Each unseen die matches a face (2..6) with probability 1/3, because ones are wild.
 */
const P_MATCH = 1 / 3;

function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** P(at least `need` matches among `n` unseen dice). */
export function atLeast(need: number, n: number, p = P_MATCH): number {
  if (need <= 0) return 1;
  if (need > n) return 0;
  let sum = 0;
  for (let k = need; k <= n; k++) sum += binom(n, k) * p ** k * (1 - p) ** (n - k);
  return Math.min(1, sum);
}

export function matches(hand: number[], face: number): number {
  return hand.filter((d) => d === face || d === 1).length;
}

/** Probability that "qty × face" is true given my hand and the total dice on the table. */
export function bidOdds(hand: number[], qty: number, face: number, totalDice: number): number {
  return atLeast(qty - matches(hand, face), totalDice - hand.length);
}

export function oddsWord(p: number): string {
  if (p >= 0.85) return "almost surely true";
  if (p >= 0.6) return "likely true";
  if (p >= 0.4) return "a coin flip";
  if (p >= 0.15) return "likely a lie";
  return "almost surely a lie";
}
