import { z } from "zod";
import { cardKey, entryId } from "../domain/normalize";
import { isRiotEvent, RIOT_EVENT_PREFIX } from "../domain/types";
import { parseObservedDeck } from "../topdeck/deck";
import type { Entry, ExclusionReason, Tournament } from "../domain/types";
import type { Snapshot } from "../domain/types";

/** Riot's sitemap lists every organized-play article; decklist posts are recognized by content. */
export const RIOT_SITEMAP = "https://riftbound.leagueoflegends.com/en-us/sitemap_loc.xml";
const ARTICLE = /^https:\/\/playriftbound\.com\/en-us\/news\/organizedplay\/([a-z0-9-]+)\/$/;

export function organizedPlayArticles(sitemap: string): string[] {
  const urls = [...sitemap.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => m[1]);
  return [...new Set(urls.filter(url => ARTICLE.test(url)))];
}

const pageSchema = z.object({
  title: z.string().min(1),
  analytics: z.object({ publishDate: z.string().datetime() }).passthrough(),
  blades: z.array(z.object({ type: z.string(), richText: z.object({ body: z.string() }).optional() }).passthrough()),
}).passthrough();

export type RiotDeck = { player: string; overallRank: number | null; text: string };
export type RiotArticle = { url: string; slug: string; title: string; publishedAt: string; decks: RiotDeck[] };

function decode(html: string) {
  return html
    .replace(/<br\s*\/?>|<\/(p|td|th|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;| /g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&(amp|quot|lt|gt|rsquo|lsquo|apos);/g, (_, e) =>
      ({ amp: "&", quot: '"', lt: "<", gt: ">", rsquo: "'", lsquo: "'", apos: "'" })[e as string]!)
    .replace(/[‘’]/g, "'");
}

// Riot's labels mapped onto the TopDeck text-export headings the shared parser validates.
const SECTIONS: Record<string, string> = {
  "legend": "Legend", "champion": "Champion", "main deck": "Mainboard", "battlefields": "Battlefields",
  "rune pool": "Runes", "runes": "Runes", "sideboard": "Sideboard",
};
// Riot sometimes omits the quantity for single-card zones.
const SINGLE_CARD_ZONES = new Set(["Legend", "Champion", "Battlefields"]);

function deckBlock(block: string): RiotDeck | null {
  const [heading, ...rest] = decode(block).split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (!heading) return null;
  let overallRank: number | null = null, section = "";
  const out: string[] = [];
  for (const line of rest) {
    const rank = /^Overall Ranking:\s*#?(\d+)/i.exec(line);
    if (rank) { overallRank = Number(rank[1]); continue; }
    if (/^Legend Rank:/i.test(line)) continue;
    const label = /^([A-Za-z ]+):\s*(.*)$/.exec(line);
    if (label && SECTIONS[label[1].toLowerCase()]) {
      section = SECTIONS[label[1].toLowerCase()];
      out.push(`~~${section}~~`);
      if (label[2]) out.push(label[2]);
      continue;
    }
    if (!section) continue;
    out.push(!/^\d+ /.test(line) && SINGLE_CARD_ZONES.has(section) ? `1 ${line}` : line);
  }
  return out.some(line => line === "~~Mainboard~~") ? { player: heading, overallRank, text: out.join("\n") } : null;
}

/** Returns null for articles without decklists. Each deck is an <h3> player heading followed by labelled sections. */
export function parseArticle(url: string, html: string): RiotArticle | null {
  const slug = ARTICLE.exec(url)?.[1];
  const data = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!slug || !data) return null;
  const page = pageSchema.parse((JSON.parse(data) as { props?: { pageProps?: { page?: unknown } } }).props?.pageProps?.page);
  const body = page.blades.map(blade => blade.richText?.body ?? "").join("\n");
  // A following <h2> section heading ("Top 8 Decks") is not part of the previous deck.
  const decks = body.split(/<h3[^>]*>/i).slice(1).map(block => deckBlock(block.split(/<h2[^>]*>/i)[0]))
    .filter((deck): deck is RiotDeck => deck !== null);
  return decks.length ? { url, slug, title: decode(page.title).trim(), publishedAt: page.analytics.publishDate, decks } : null;
}

export function riotSnapshot(article: RiotArticle, importedAt = new Date().toISOString()): Snapshot {
  const tournamentId = RIOT_EVENT_PREFIX + article.slug;
  const byPlayer = new Map<string, Entry>();
  for (const deck of [...article.decks].sort((a, b) => (a.overallRank ?? Infinity) - (b.overallRank ?? Infinity))) {
    const playerId = cardKey(deck.player);
    const base: Entry = {
      id: entryId(tournamentId, playerId), tournamentId, playerId, playerName: deck.player, rank: deck.overallRank,
      record: { wins: null, losses: null, draws: null, byes: null, scope: "unknown" },
      legend: null, chosenChampion: null, main: [], otherZones: {}, mainEligible: false,
      exclusionReason: "ambiguous_main_section", warnings: [], sourceDeckUrl: article.url, parserVersion: 3,
    };
    const entry = parseObservedDeck(base, { decklist: deck.text });
    const kept = byPlayer.get(playerId);
    // Riot repeats a player in both its Top 8 and Best-of sections; keep the best-ranked copy.
    if (!kept) byPlayer.set(playerId, entry);
    else if (JSON.stringify([kept.legend, kept.main]) !== JSON.stringify([entry.legend, entry.main]))
      kept.warnings.push("Riot published another, different list under this player name; only this one is kept.");
  }
  const entries = [...byPlayer.values()];
  const exclusions: Partial<Record<ExclusionReason, number>> = {};
  for (const entry of entries) if (entry.exclusionReason)
    exclusions[entry.exclusionReason] = (exclusions[entry.exclusionReason] ?? 0) + 1;
  const event: Tournament = {
    id: tournamentId, name: article.title,
    // shortcut: Riot gives only the article's publish date, usually a few days after the event; use an event date if Riot adds one.
    startAt: new Date(article.publishedAt).toISOString(),
    sourceUrl: article.url, game: "Riftbound", format: "Constructed", importedAt,
    sourceRows: entries.length, fieldSize: null, fieldSizeProvenance: "unknown", exclusions,
  };
  return { complete: true, event, entries, raw: { source: "riot", url: article.url, decks: article.decks } };
}

const STOP_WORDS = new Set(["best", "ofs", "for", "the", "top", "decks", "deck", "out", "from", "championship", "regional", "qualifier"]);
/** A TopDeck event in the ten days before publication whose name shares a place word means the article is a likely duplicate. */
export function duplicateTopDeckEvent(article: RiotArticle, events: Tournament[]): Tournament | null {
  const published = Date.parse(article.publishedAt);
  const words = cardKey(article.title).replace(/'s\b/g, "").split(/[^a-z]+/).filter(word => word.length >= 4 && !STOP_WORDS.has(word));
  return events.find(event => {
    const at = Date.parse(event.startAt);
    return !isRiotEvent(event.id) && at <= published && at >= published - 10 * 86400000 &&
      words.some(word => new RegExp(`\\b${word}\\b`).test(cardKey(event.name)));
  }) ?? null;
}
