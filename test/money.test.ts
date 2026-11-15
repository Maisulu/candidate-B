import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, parseMoney } from '../src/money.ts';

test('сумма из строки переводится в целые копейки', () => {
  assert.equal(parseMoney('300000.00'), 30000000n);
  assert.equal(parseMoney('0.01'), 1n);
  assert.equal(parseMoney('15000.5'), 1500050n);
  assert.equal(parseMoney('90000'), 9000000n);
  assert.equal(parseMoney(' 45000.00 '), 4500000n);
});

test('копейки не теряются там, где float ошибся бы', () => {
  // 0.1 + 0.2 в float = 0.30000000000000004
  assert.equal(parseMoney('0.10') + parseMoney('0.20'), parseMoney('0.30'));
  // очень большие суммы точны
  assert.equal(parseMoney('90071992547409.93'), 9007199254740993n);
});

test('некорректные суммы отвергаются', () => {
  for (const bad of ['', 'abc', '-100.00', '100.001', '1,5', '1e5', '.50', '100.']) {
    assert.throws(() => parseMoney(bad), /Некорректная сумма/, bad);
  }
});

test('форматирование для отчёта', () => {
  assert.equal(formatMoney(30000000n), '300 000,00');
  assert.equal(formatMoney(0n), '0,00');
  assert.equal(formatMoney(1n), '0,01');
  assert.equal(formatMoney(166666667n), '1 666 666,67');
  assert.equal(formatMoney(-500000n), '-5 000,00');
});
