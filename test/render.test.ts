import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadDataset, loadDisputed } from '../src/load.ts';
import { buildReport } from '../src/report.ts';
import { renderCsv, renderText } from '../src/render.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const report = buildReport(loadDataset(`${ROOT}data`).data, '2026-11-10', loadDisputed(`${ROOT}config/disputed.json`));

test('текстовый отчёт содержит ключевые строки на 10.11.2026', () => {
  const text = renderText(report);
  assert.match(text, /ОТЧЁТ ПО ОПЛАТАМ НА 10\.11\.2026/);
  assert.match(text, /W-13\s+Съёмка: аксессуары\s+отменена 12\.10\.2026\s+100 000,00\s+-\s+-\s+не к оплате/);
  assert.match(text, /W-14 .*спорный платёж P-3/);
  assert.match(text, /Осталось оплатить по договору \(за вычетом аванса\)\s+185 000,00/);
  assert.match(text, /в т\.ч\. аванс без привязки к работе\s+25 000,00/);
  assert.match(text, /В очереди на оплату \(ещё не выплачено\)\s+150 000,00\s+P-4/);
  assert.match(text, /P-2\s+50 000,00\s+возвращён 10\.09\.2026/);
  assert.doesNotMatch(text, /^\s+P-8\s/m, 'P-8 от 12.11 нет в списке платежей');
  assert.match(text, /\(!\) P-7, 5 000,00: .*Доплата/);
  assert.match(text, /P-7\s+5 000,00\s+выплачен 02\.11\.2026\s+без привязки\s+Доплата {2}\(!\) спорный/);
  assert.doesNotMatch(text, /Перенос в котёл/, 'на реальных данных переносов нет');
});

test('предупреждение о переносе в котёл выводится у договора', () => {
  const cr = report.contracts[0]!;
  const text = renderText({ ...report, contracts: [{ ...cr, notices: ['P-9: тест переноса'] }] });
  assert.match(text, /\(!\) Перенос в котёл: P-9: тест переноса/);
  const csv = renderCsv({ ...report, contracts: [{ ...cr, notices: ['P-9: тест переноса'] }] });
  assert.match(csv, /итог договора;D-1;.*P-9: тест переноса/);
});

test('предупреждения по данным выводятся в конце', () => {
  assert.match(renderText(report, ['W-1: что-то не так']), /Предупреждения по данным:\n {2}- W-1: что-то не так/);
});

test('CSV: BOM, разделитель «;», строки работ и итогов, числа с запятой без пробелов', () => {
  const csv = renderCsv(report);
  assert.ok(csv.startsWith('﻿Строка;Договор;'));
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines.length, 1 + 9 + 2);
  const d1Total = lines.find((l) => l.startsWith('итог договора;D-1;'))!;
  assert.equal(d1Total.split(';').slice(7, 14).join(';'), '500000,00;315000,00;185000,00;600000,00;15000,00;0,00;150000,00');
  assert.ok(lines.some((l) => l.startsWith('работа;D-2;Иван Петров, дизайнер;W-23;Упаковка;запланирована;;40000,00;0,00;40000,00;')));
});

function runCli(...args: string[]) {
  return spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', `${ROOT}src/cli.ts`, ...args], { encoding: 'utf8' });
}

test('CLI: отчёт одной командой', () => {
  const r = runCli('10.11.2026');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /185 000,00/);
  assert.equal(r.stderr, '');
});

test('CLI: кривая дата - понятная ошибка и ненулевой код выхода', () => {
  const r = runCli('31.11.2026');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Некорректная дата/);
  assert.equal(runCli().status, 2);
});
