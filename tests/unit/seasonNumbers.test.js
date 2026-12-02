// Unit tests: npm run test:unit
// Which of its club's seasons a season is (#44): the season card shows the number with the name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numberSeasons } from '../../src/utils/seasonNumbers.js';

test("a club's seasons are numbered from its first, as GET /api/clubs/:id/seasons lists them newest first", () => {
  const history = [
    { id: 's3', name: 'Harvest Season', startDate: '2026-09-01T00:00:00.000Z' },
    { id: 's2', name: 'Season 2', startDate: '2026-06-01T00:00:00.000Z' },
    { id: 's1', name: 'Season 1', startDate: '2026-03-01T00:00:00.000Z' },
  ];
  assert.deepEqual(numberSeasons(history).map(({ id, number }) => [id, number]), [['s3', 3], ['s2', 2], ['s1', 1]]);
});

test("a club's seasons are numbered in the order they were made, whatever their start dates", () => {
  // The second season was made with a start date before the first's, as an admin may set one
  const history = [
    { id: 's1', name: 'Season 1', startDate: '2026-06-01T00:00:00.000Z', createdAt: '2026-05-20T09:00:00.000Z' },
    { id: 's2', name: 'Backdated', startDate: '2026-03-01T00:00:00.000Z', createdAt: '2026-08-02T09:00:00.000Z' },
  ];
  assert.deepEqual(numberSeasons(history).map(({ id, number }) => [id, number]), [['s1', 1], ['s2', 2]]);
});
