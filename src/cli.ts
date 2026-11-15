import { writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseReportDate } from './dates.ts';
import { loadDataset, loadDisputed } from './load.ts';
import { buildReport } from './report.ts';
import { renderCsv, renderText } from './render.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const USAGE = `Отчёт по оплатам работ и договоров на дату.

Запуск:
  npm run report -- <дата> [--csv файл.csv] [--data папка] [--disputed файл.json]

  <дата>        дата отчёта: 10.11.2026 или 2026-11-10 (включительно)
  --csv         дополнительно сохранить отчёт в CSV (для Excel)
  --data        папка с contracts.csv, works.csv, payments.csv (по умолчанию data/ проекта)
  --disputed    список спорных платежей (по умолчанию config/disputed.json проекта)

Пример:
  npm run report -- 10.11.2026 --csv report.csv
`;

function main(argv: string[]): number {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      date: { type: 'string' },
      csv: { type: 'string' },
      data: { type: 'string' },
      disputed: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const dateArg = values.date ?? positionals[0];
  if (!dateArg) {
    process.stderr.write(`Не указана дата отчёта.\n\n${USAGE}`);
    return 2;
  }
  const date = parseReportDate(dateArg);
  const { data, warnings } = loadDataset(values.data ?? `${ROOT}data`);
  const disputedPath = values.disputed ?? `${ROOT}config/disputed.json`;
  const disputed = existsSync(disputedPath) ? loadDisputed(disputedPath) : new Map<string, string>();

  const report = buildReport(data, date, disputed);
  process.stdout.write(renderText(report, warnings));
  if (values.csv) {
    writeFileSync(values.csv, renderCsv(report), 'utf8');
    process.stdout.write(`\nCSV сохранён: ${values.csv}\n`);
  }
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  process.stderr.write(`Ошибка: ${(e as Error).message}\n`);
  process.exitCode = 1;
}
