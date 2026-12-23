import { z } from "zod";
// Documented outer contract only; no guessed Riftbound deck sections.
export const eventSchema = z
  .object({
    TID: z.string().min(1),
    tournamentName: z.string(),
    startDate: z.number().finite().nonnegative().max(8640000000000),
    game: z.string(),
    format: z.string(),
    standings: z.array(z.record(z.string(), z.unknown())),
    isLeague: z.boolean().optional(),
    isTeamEvent: z.boolean().optional(),
  })
  .passthrough();
export type SourceEvent = z.infer<typeof eventSchema>;
export function supportedEvent(event: SourceEvent) {
  return (
    event.game === "Riftbound" &&
    event.format === "Constructed" &&
    !event.isLeague &&
    !event.isTeamEvent &&
    !event.standings.some((row) => Array.isArray(row.players))
  );
}
export function parseEvents(value: unknown) {
  return z.array(eventSchema).parse(value);
}
export function newest(events: SourceEvent[]) {
  return [...events].sort(
    (a, b) => b.startDate - a.startDate || a.TID.localeCompare(b.TID),
  );
}
export function discoveryBody(days: number, minPlayers: number) {
  return {
    game: "Riftbound",
    format: "Constructed",
    last: days,
    participantMin: minPlayers,
    columns: ["id"],
    leagues: false,
    rounds: false,
  };
}
export function detailBody(ids: string[]) {
  return {
    TID: ids,
    columns: ["id", "name", "decklist", "wins", "losses", "draws", "byes"],
    rounds: false,
  };
}
