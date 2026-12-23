import type { AnalysisEntry as Entry } from "./types";

export type WinRateBucket = { decks: number; wins: number; games: number; rate: number | null };
/** `copies[n]` pools decks playing n copies (3 includes any more); `copies[0]` is the baseline. */
export type CardImpact = { copies: WinRateBucket[]; included: WinRateBucket; delta: number | null };

export const LOW_SAMPLE_DECKS = 5;

const bucket = (decks: number, wins: number, games: number): WinRateBucket =>
  ({ decks, wins, games, rate: games > 0 ? wins / games : null });

export type ImpactSort = "desc" | "asc";

/** Orders rows by the shown impact delta; rows without a delta come last. Ties keep their incoming order. */
export function sortByImpact<T extends { cardKey: string }>(rows: T[], impact: Map<string, CardImpact>, direction: ImpactSort): T[] {
  const delta = (row: T) => impact.get(row.cardKey)?.delta ?? null;
  return [...rows].sort((a, b) => {
    const left = delta(a), right = delta(b);
    if (left === null || right === null) return (left === null ? 1 : 0) - (right === null ? 1 : 0);
    return direction === "desc" ? right - left : left - right;
  });
}

/** Pooled game win rates of decks by copies of each card, among decks with a complete record. */
export function cardImpact(source: Entry[], zone: "main" | "sideboard" | "battlefields" = "main"): Map<string, CardImpact> {
  let decks = 0, wins = 0, games = 0;
  const cards = new Map<string, { decks: number[]; wins: number[]; games: number[] }>();
  for (const entry of source) {
    const list = zone === "main" ? entry.main : entry.otherZones[zone];
    const { wins: w, losses, draws } = entry.record;
    if (!list || w === null || losses === null || draws === null || w + losses + draws === 0) continue;
    const played = w + losses + draws;
    decks++; wins += w; games += played;
    for (const card of list) {
      const row = cards.get(card.cardKey) ?? { decks: [0, 0, 0, 0], wins: [0, 0, 0, 0], games: [0, 0, 0, 0] };
      const copies = Math.min(Math.max(card.quantity, 1), 3);
      row.decks[copies]++; row.wins[copies] += w; row.games[copies] += played;
      cards.set(card.cardKey, row);
    }
  }
  const sum = (values: number[]) => values[1] + values[2] + values[3];
  return new Map([...cards].map(([cardKey, row]) => {
    const included = bucket(sum(row.decks), sum(row.wins), sum(row.games));
    const without = bucket(decks - included.decks, wins - included.wins, games - included.games);
    const copies = [without, ...[1, 2, 3].map(n => bucket(row.decks[n], row.wins[n], row.games[n]))];
    const delta = included.rate !== null && without.rate !== null ? included.rate - without.rate : null;
    return [cardKey, { copies, included, delta }];
  }));
}
