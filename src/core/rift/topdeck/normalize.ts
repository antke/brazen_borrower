import type { Entry, ExclusionReason } from "../domain/types";
import { entryId, identity } from "../domain/normalize";
import { parseObservedDeck } from "./deck";
export function normalizeSourceRow(
  tournamentId: string,
  row: Record<string, unknown>,
): { entry: Entry | null; reason: ExclusionReason | null } {
  if (typeof row.id !== "string" || !row.id.trim())
    return { entry: null, reason: "missing_player_id" };
  const text = typeof row.decklist === "string" ? row.decklist.trim() : "";
  let sourceDeckUrl: string | null = null;
  try {
    const url = new URL(text);
    if (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    )
      sourceDeckUrl = url.href;
  } catch {}
  const legend = identity(typeof row.leader === "string" ? row.leader : null);
  const reason: ExclusionReason =
    !text && !row.deckObj
      ? "missing_deck"
      : sourceDeckUrl && !row.deckObj
        ? "external_url_only"
        : !legend
          ? "unknown_legend"
          : "unknown_chosen_champion";
  const base: Entry = {
    id: entryId(tournamentId, row.id),
    tournamentId,
    playerId: row.id,
    playerName: typeof row.name === "string" ? row.name : "Unnamed player",
    rank: null,
    record: {
      wins: null,
      losses: null,
      draws: null,
      byes: null,
      scope: "unknown",
    },
    legend,
    chosenChampion: null,
    main: [],
    otherZones: {},
    mainEligible: false,
    exclusionReason: reason,
    warnings: [],
    sourceDeckUrl,
    parserVersion: 3,
  };
  const entry = parseObservedDeck(base, row);
  return { entry, reason: entry.exclusionReason };
}
