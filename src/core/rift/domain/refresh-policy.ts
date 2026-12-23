import type { Tournament } from './types';
export const DISCOVERY_INTERVAL = 3600000;
export const EVENT_REFRESH_INTERVAL = 86400000;
export const EVENT_REFRESH_WINDOW = 7 * EVENT_REFRESH_INTERVAL;

/** Recheck daily for a week after an event ends; older history stays immutable. */
export function refreshInterval(event: Tournament, endDate: number | null, now: number) {
  const ended = endDate ? endDate * 1000 : Date.parse(event.startAt);
  return now - ended >= EVENT_REFRESH_WINDOW ? Infinity : EVENT_REFRESH_INTERVAL;
}
