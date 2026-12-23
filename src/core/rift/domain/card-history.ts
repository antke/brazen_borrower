import { eventDate } from "./dates";
import type { AnalysisEntry as Entry, Tournament } from "./types";

const DAY = 86_400_000;
export function weekStart(date: string) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  return day.toISOString().slice(0, 10);
}
export type HistoryWeek = {
  date: string;
  included: number;
  total: number;
  events: number;
  fraction: number | null;
};
export function cardHistory(
  events: Pick<Tournament, "id" | "startAt">[], entries: Entry[], cardKey: string,
  zone: "main" | "sideboard" | "battlefields",
  availableFrom: string | null = null,
) {
  const dates = new Map(events.map(event => [event.id, eventDate(event.startAt)]));
  const weeks = new Map<string, { included: number; total: number; events: Set<string> }>();
  const contributing = new Set<string>();
  const histogram: Record<number, number> = {};
  let included = 0, total = 0, copies = 0;
  for (const entry of entries) {
    const date = dates.get(entry.tournamentId);
    const cards = zone === "main" ? entry.main : entry.otherZones[zone];
    if (!date || (availableFrom && date < availableFrom) || !entry.mainEligible || cards === undefined) continue;
    const quantity = cards.find(card => card.cardKey === cardKey)?.quantity ?? 0;
    const week = weekStart(date);
    const bucket = weeks.get(week) ?? { included: 0, total: 0, events: new Set<string>() };
    bucket.total++;
    bucket.included += Number(quantity > 0);
    bucket.events.add(entry.tournamentId);
    weeks.set(week, bucket);
    contributing.add(entry.tournamentId);
    total++;
    included += Number(quantity > 0);
    copies += quantity;
    histogram[quantity] = (histogram[quantity] ?? 0) + 1;
  }
  const ordered = [...weeks.keys()].sort();
  const timeline: HistoryWeek[] = [];
  if (ordered.length) {
    const end = Date.parse(ordered.at(-1)!);
    for (let time = Date.parse(ordered[0]); time <= end; time += 7 * DAY) {
      const date = new Date(time).toISOString().slice(0, 10);
      const week = weeks.get(date);
      timeline.push({ date: availableFrom && date < availableFrom ? availableFrom : date, included: week?.included ?? 0, total: week?.total ?? 0,
        events: week?.events.size ?? 0, fraction: week ? week.included / week.total : null });
    }
  }
  return { included, total, notIncluded: total - included, histogram,
    averageCopies: included ? copies / included : null,
    events: contributing.size, timeline };
}
export type CardHistory = ReturnType<typeof cardHistory>;
