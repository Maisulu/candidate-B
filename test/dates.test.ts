import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, happenedBy, parseIsoDate, parseReportDate } from '../src/dates.ts';

test('дата отчёта принимается как ДД.ММ.ГГГГ и как ГГГГ-ММ-ДД', () => {
  assert.equal(parseReportDate('10.11.2026'), '2026-11-10');
  assert.equal(parseReportDate('2026-11-10'), '2026-11-10');
});

test('несуществующие и кривые даты отвергаются', () => {
  for (const bad of ['31.11.2026', '2026-02-29', '2026-13-01', '10/11/2026', '1.11.2026', '']) {
    assert.throws(() => parseReportDate(bad), bad);
  }
  assert.equal(parseIsoDate('2028-02-29'), '2028-02-29');
});

test('событие в день отчёта уже произошло (дата включительно)', () => {
  assert.equal(happenedBy('2026-11-10', '2026-11-10'), true);
  assert.equal(happenedBy('2026-11-09', '2026-11-10'), true);
  assert.equal(happenedBy('2026-11-11', '2026-11-10'), false);
  assert.equal(happenedBy(null, '2026-11-10'), false);
});

test('формат даты для вывода', () => {
  assert.equal(formatDate('2026-11-10'), '10.11.2026');
});
