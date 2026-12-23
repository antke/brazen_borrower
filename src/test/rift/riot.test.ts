import { describe, expect, it } from "vitest";
import { duplicateTopDeckEvent, organizedPlayArticles, parseArticle, riotSnapshot } from "@/core/rift/riot/articles";
import { syntheticEvent } from "./fixtures/synthetic";

const URL = "https://playriftbound.com/en-us/news/organizedplay/stuttgarts-top-decks/";
const main = (extra = "") => Array.from({ length: 13 }, (_, i) => `3 Card ${i + 1}${extra}`);
// Riot's Nov 2026 layout: one <td>, sections split by <br>, quantities on every line.
const brDeck = (player: string, rank: number, legend = "Riven, The Exile") => `<table><tbody><tr><td colspan="2"><h3>${player}</h3>
  <p><strong>Legend Rank:</strong>&nbsp;#1/126<br><strong>Overall Ranking:</strong>&nbsp;#${rank}</p></td></tr>
  <tr><td><strong>Legend:</strong> &nbsp;<br>1 ${legend} &nbsp;<br><strong>Champion:</strong>&nbsp;<br>1 Riven, Broken Blade<br>
  <strong>Main Deck:</strong><br>${main().join(" &nbsp;<br>")}<br><strong>Battlefields:</strong><br>1 Minefield<br>1 Zaun Warrens<br>1 Veiled Temple<br>
  <strong>Rune Pool:</strong><br>9 Chaos Rune<br>3 Order Rune<br><strong>Sideboard:</strong><br>1 Abandon</td></tr></tbody></table>`;
// Riot's mid-2026 layout: <p> per section, single-card zones without quantities.
const pDeck = `<table><tbody><tr><td><h3>On&nbsp; Curve&nbsp; Player</h3><p><strong>Overall Ranking:</strong> #8</p></td></tr><tr><td>
  <p><strong>Legend:</strong>&nbsp;<br>Kennen, Heart of the Tempest</p><p><strong>Champion:</strong><br>Kennen, Storm of Shuriken</p>
  <p><strong>Main Deck:</strong><br>${main().join("<br>")}</p><p><strong>Battlefields:</strong><br>Aspirant&#39;s Climb<br>Minefield<br>Zaun Warrens</p>
  <p><strong>Rune Pool:</strong><br>6 Chaos Rune<br>6 Order Rune</p><p><strong>Sideboard:</strong><br>2 Gust</p></td></tr></tbody></table>`;
function page(body: string, title = "Stuttgart&#39;s Top Decks") {
  const data = { props: { pageProps: { page: { title, analytics: { publishDate: "2026-11-11T17:00:00.000Z" },
    blades: [{ type: "articleMasthead" }, { type: "articleRichText", richText: { type: "html", body } }] } } } };
  return `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></html>`;
}

describe("Riot organized-play articles", () => {
  it("lists only organized-play article URLs from the sitemap", () => {
    const xml = `<urlset><url><loc>${URL}</loc></url><url><loc>https://playriftbound.com/en-us/news/organizedplay/</loc></url>
      <url><loc>https://playriftbound.com/en-us/news/dev/some-post/</loc></url><url><loc>${URL}</loc></url></urlset>`;
    expect(organizedPlayArticles(xml)).toEqual([URL]);
  });

  it("returns null for articles without decklists", () => {
    expect(parseArticle(URL, page("<p>Event announcement</p><h3>Schedule</h3><p>Saturday</p>"))).toBeNull();
  });

  it("parses both layouts through the shared deck validation and de-duplicates repeated players", () => {
    const article = parseArticle(URL, page(`<h2>Best-of Decks</h2>${brDeck("Alpha", 2)}${pDeck}<h2>Top 8 Decks</h2>${brDeck("Alpha", 2)}${brDeck("Bravo", 3)}`))!;
    expect(article).toMatchObject({ slug: "stuttgarts-top-decks", title: "Stuttgart's Top Decks", publishedAt: "2026-11-11T17:00:00.000Z" });
    expect(article.decks.map(d => [d.player, d.overallRank])).toEqual([["Alpha", 2], ["On Curve Player", 8], ["Alpha", 2], ["Bravo", 3]]);
    const { event, entries } = riotSnapshot(article, "2026-11-12T00:00:00.000Z");
    expect(event).toMatchObject({ id: "riot:stuttgarts-top-decks", sourceUrl: URL, sourceRows: 3, fieldSize: null, exclusions: {} });
    expect(entries.map(e => [e.playerName, e.rank, e.mainEligible, e.legend?.name, e.chosenChampion?.name])).toEqual([
      ["Alpha", 2, true, "Riven, The Exile", "Riven, Broken Blade"],
      ["Bravo", 3, true, "Riven, The Exile", "Riven, Broken Blade"],
      ["On Curve Player", 8, true, "Kennen, Heart of the Tempest", "Kennen, Storm of Shuriken"],
    ]);
    const kennen = entries[2];
    expect(kennen.main.reduce((n, c) => n + c.quantity, 0)).toBe(39);
    expect(kennen.otherZones.battlefields?.map(c => c.name)).toEqual(["Aspirant's Climb", "Minefield", "Zaun Warrens"]);
    expect(kennen.otherZones.runes?.map(c => [c.name, c.quantity])).toEqual([["Chaos Rune", 6], ["Order Rune", 6]]);
    expect(entries[0].warnings).toEqual([]);
  });

  it("keeps the best-ranked copy and flags a different list under the same name", () => {
    const article = parseArticle(URL, page(brDeck("Alpha", 5, "Kai'Sa, Daughter of the Void") + brDeck("Alpha", 2)))!;
    const { entries } = riotSnapshot(article);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ rank: 2, legend: { name: "Riven, The Exile" } });
    expect(entries[0].warnings[0]).toMatch(/different list/);
  });

  it("rejects incomplete lists instead of guessing", () => {
    const short = brDeck("Alpha", 1).replace("3 Card 13", "2 Card 13");
    const { entries } = riotSnapshot(parseArticle(URL, page(short))!);
    expect(entries[0]).toMatchObject({ mainEligible: false, exclusionReason: "invalid_main_quantities" });
  });

  it("flags an article whose event already exists on TopDeck", () => {
    const article = parseArticle(URL, page(brDeck("Alpha", 1)))!;
    const topdeck = { ...syntheticEvent(), id: "td-1", name: "Regional Championship Stuttgart", startAt: "2026-11-07T09:00:00.000Z" };
    expect(duplicateTopDeckEvent(article, [topdeck])?.id).toBe("td-1");
    expect(duplicateTopDeckEvent(article, [{ ...topdeck, startAt: "2026-10-01T09:00:00.000Z" }])).toBeNull();
    expect(duplicateTopDeckEvent(article, [{ ...topdeck, name: "Nexus Night" }])).toBeNull();
    expect(duplicateTopDeckEvent(article, [{ ...topdeck, id: "riot:other" }])).toBeNull();
  });
});
