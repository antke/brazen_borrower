export type CardCount = { cardKey: string; name: string; quantity: number };
export type Identity = { key: string; name: string };
export type Zone = "main" | "sideboard" | "runes" | "battlefields";
export type ExclusionReason =
  | "missing_player_id"
  | "missing_deck"
  | "external_url_only"
  | "unsupported_format"
  | "unknown_legend"
  | "unknown_chosen_champion"
  | "ambiguous_main_section"
  | "invalid_main_quantities";
export type Entry = {
  id: string;
  tournamentId: string;
  playerId: string;
  playerName: string;
  rank: number | null;
  record: {
    wins: number | null;
    losses: number | null;
    draws: number | null;
    byes: number | null;
    scope: "overall" | "swiss" | "unknown";
  };
  legend: Identity | null;
  chosenChampion: Identity | null;
  main: CardCount[];
  otherZones: Partial<Record<Exclude<Zone, "main">, CardCount[]>>;
  mainEligible: boolean;
  exclusionReason: ExclusionReason | null;
  warnings: string[];
  sourceDeckUrl: string | null;
  parserVersion: number;
};
export type Tournament = {
  id: string;
  name: string;
  startAt: string;
  sourceUrl: string | null;
  game: string;
  format: string;
  importedAt: string;
  sourceRows: number;
  fieldSize: number | null;
  fieldSizeProvenance: "reported" | "verified_complete_standings" | "unknown";
  exclusions: Partial<Record<ExclusionReason, number>>;
};
export type ImportSettings = {
  days: number;
  minPlayers: number;
  maxEvents: number;
  mode?: "expand" | "refresh";
  eventIds?: string[];
};
export type ImportSummary = {
  id: string;
  startedAt: string;
  endedAt: string | null;
  settings: ImportSettings;
  discovered: number;
  alreadyImported?: number;
  remainingEvents?: number;
  eventResults?: {
    id: string;
    name: string;
    sourceRows: number;
    eligible: number;
  }[];
  selectedIds: string[];
  importedIds: string[];
  sourceRows: number;
  eligible: number;
  exclusions: Partial<Record<ExclusionReason, number>>;
  errors: { eventId: string | null; message: string }[];
};

export type Snapshot = { event: Tournament; entries: Entry[]; raw: unknown; complete: true }
export const RIOT_EVENT_PREFIX = "riot:"
export const isRiotEvent = (id: string) => id.startsWith(RIOT_EVENT_PREFIX)

export type AnalysisEntry = Pick<Entry, "id" | "tournamentId" | "rank" | "record" | "main" | "otherZones" | "legend" | "chosenChampion" | "mainEligible">
