/** English releases used for chart markers and card-history availability.
 * Dates checked against the publisher's announcements on 2026-10-27.
 */
export const setReleases = [
  { label: "Origins", shortLabel: "OGN", date: "2025-10-31", source: "https://playriftbound.com/en-us/news/announcements/how-to-buy-riftbound/" },
  { label: "Spiritforged", shortLabel: "SFD", date: "2026-02-13", source: "https://playriftbound.com/en-us/news/announcements/january-merch-store-updates/" },
  { label: "Unleashed", shortLabel: "UNL", date: "2026-05-08", source: "https://uvsgames.com/wp-content/uploads/2026/03/Riftbound-Unleashed-Sell-Sheets.pdf" },
  { label: "Vendetta", shortLabel: "VEN", date: "2026-07-31", source: "https://riftbound.leagueoflegends.com/en-us/news/announcements/riftbounds-latest-2026-roadmap/" },
  { label: "Radiance", shortLabel: "RAD", date: "2026-10-23", source: "https://playriftbound.com/en-us/news/announcements/the-radiance-overview/" },
] as const;

/** Keep history when a printing is unknown; a reprint must not hide an older release. */
export function cardReleaseDate(sourceIds: readonly string[]): string | null {
  if (!sourceIds.length) return null;
  const dates: string[] = [];
  for (const id of sourceIds) {
    const release = setReleases.find(set => set.shortLabel === id.split('-')[0]);
    if (!release) return null;
    dates.push(release.date);
  }
  return dates.sort()[0];
}
