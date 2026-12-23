import { describe, expect, it } from 'vitest';
import { refreshInterval } from '@/core/rift/domain/refresh-policy';
import { syntheticEvent } from './fixtures/synthetic';
const DAY = 86400000, start = Date.UTC(2026, 0, 1);
const complete = { ...syntheticEvent(), startAt: new Date(start).toISOString(), exclusions: {} };
describe('daily first-week refresh policy', () => {
  it.each([complete, { ...complete, exclusions: { missing_deck: 1 } }])('checks daily then permanently settles, including missing lists', event => {
    expect(refreshInterval(event, null, start)).toBe(DAY);
    expect(refreshInterval(event, null, start + 7 * DAY - 1)).toBe(DAY);
    expect(refreshInterval(event, null, start + 7 * DAY)).toBe(Infinity);
    expect(refreshInterval(event, null, start + 30 * DAY)).toBe(Infinity);
  });
  it('uses completion rather than start time for multi-day events', () => {
    expect(refreshInterval(complete, (start + 3 * DAY) / 1000, start + 9 * DAY)).toBe(DAY);
    expect(refreshInterval(complete, (start + 3 * DAY) / 1000, start + 10 * DAY)).toBe(Infinity);
  });
});
