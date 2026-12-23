/** Full public standings, not the subset of usable decklists or ticket sales. */
export function verifiedFieldSize(bulk: Record<string, unknown>, info: Record<string, unknown>, standings: unknown): number | null {
  if (info.status !== 'Complete' || info.tid !== bulk.TID || info.startDate !== bulk.startDate || bulk.game !== 'Riftbound' || bulk.format !== 'Constructed' || bulk.isTeamEvent || bulk.isLeague || !Array.isArray(bulk.standings) || !Array.isArray(standings) || !standings.length) return null;
  if (['hasMore','nextPage','nextCursor','truncated'].some(k=>bulk[k] || info[k])) return null;
  const rows = standings as Record<string,unknown>[];
  if (rows.some(r=>!r || typeof r.id !== 'string' || !r.id.trim() || r.players)) return null;
  const ids = rows.map(r=>r.id as string).sort();
  const other = (bulk.standings as Record<string,unknown>[]).map(r=>r?.id).sort();
  if (new Set(ids).size !== ids.length || JSON.stringify(ids)!==JSON.stringify(other)) return null;
  const ranks = rows.map(r=>r.standing).sort((a,b)=>Number(a)-Number(b));
  return ranks.every((rank,i)=>rank===i+1) ? rows.length : null;
}
