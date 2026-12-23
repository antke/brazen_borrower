import type { Entry, Tournament } from './types';

/** Import timestamps are bookkeeping, not a change to a saved tournament. */
export function snapshotContent(event: Tournament, entries: Entry[]) {
  const { importedAt: _importedAt, ...metadata } = event;
  void _importedAt;
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, item]) => [key, canonical(item)])) : value;
  return JSON.stringify(canonical({ event: metadata, entries: [...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) }));
}
