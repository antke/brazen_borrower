// SYNTHETIC ONLY. No real players, cards, tournaments or provider deck schema.
import type { Entry, Tournament } from "@/core/rift/domain/types";
import { normalizeDeck, entryId } from "@/core/rift/domain/normalize";
import type { Snapshot } from "@/core/rift/domain/types";
export function baseEntry(player = "alice", event = "synthetic-event"): Entry {
  return {
    id: entryId(event, player),
    tournamentId: event,
    playerId: player,
    playerName: `Synthetic ${player}`,
    rank: player === "alice" ? 1 : 12,
    record: {
      wins: null,
      losses: null,
      draws: null,
      byes: null,
      scope: "unknown",
    },
    legend: null,
    chosenChampion: null,
    main: [],
    otherZones: {},
    mainEligible: false,
    exclusionReason: null,
    warnings: [],
    sourceDeckUrl: null,
    parserVersion: 1,
  };
}
export function syntheticEntry(player = "alice", event = "synthetic-event") {
  const main = [
    ...Array.from({ length: 12 }, (_, i) => ({
      name: `Synthetic Card ${String(i + 1).padStart(2, "0")}`,
      quantity: 3,
    })),
    { name: "Synthetic Champion — Chosen", quantity: 1 },
    {
      name: player === "alice" ? "Synthetic Flex A" : "Synthetic Flex B",
      quantity: 2,
    },
  ];
  return normalizeDeck(baseEntry(player, event), {
    legend: "Synthetic Legend",
    chosenChampion: "Synthetic Champion — Chosen",
    chosenCopy: "separate",
    main,
  });
}
export function syntheticEvent(id = "synthetic-event"): Tournament {
  return {
    id,
    name: "Synthetic test tournament",
    startAt: new Date().toISOString(),
    sourceUrl: null,
    game: "Riftbound",
    format: "Constructed",
    importedAt: new Date().toISOString(),
    sourceRows: 2,
    fieldSize: 64,
    fieldSizeProvenance: "reported",
    exclusions: {},
  };
}
export function syntheticSnapshot(id = "synthetic-event"): Snapshot {
  return {
    event: syntheticEvent(id),
    entries: [syntheticEntry("alice", id), syntheticEntry("bob", id)],
    raw: { synthetic: true },
    complete: true,
  };
}
