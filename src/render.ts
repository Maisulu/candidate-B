import { formatDate } from './dates.ts';
import { formatMoney, type Kopecks } from './money.ts';
import type { ContractReport, PaymentLine, Report, WorkLine } from './report.ts';

const WORK_STATE: Record<WorkLine['state'], string> = {
  done: 'выполнена',
  planned: 'запланирована',
  cancelled: 'отменена',
};

const PAYMENT_STATE: Record<PaymentLine['state'], string> = {
  paid: 'выплачен',
  refunded: 'возвращён',
  queued: 'в очереди с',
};

function workStatus(w: WorkLine): string {
  return w.stateDate ? `${WORK_STATE[w.state]} ${formatDate(w.stateDate)}` : WORK_STATE[w.state];
}

type Align = 'l' | 'r';

function table(header: string[], rows: string[][], align: Align[], indent = '  '): string[] {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (cells: string[]) =>
    indent +
    cells
      .map((cell, i) => (align[i] === 'r' ? cell.padStart(widths[i]!) : cell.padEnd(widths[i]!)))
      .join('  ')
      .trimEnd();
  return [line(header), indent + widths.map((w) => '-'.repeat(w)).join('  '), ...rows.map(line)];
}

function workNote(w: WorkLine, markDisputed = true): string {
  if (w.state === 'cancelled') return 'не к оплате';
  const parts: string[] = [];
  if (w.paidLinked > 0n && w.paidFromPool > 0n) {
    parts.push(`${formatMoney(w.paidLinked)} по привязанным платежам + ${formatMoney(w.paidFromPool)} из платежей без привязки`);
  } else if (w.paidLinked > 0n) {
    parts.push('по привязанным платежам');
  } else if (w.paidFromPool > 0n) {
    parts.push('из платежей без привязки');
  }
  if (markDisputed) for (const d of w.disputed) parts.push(`(!) спорный платёж ${d.paymentId}`);
  return parts.join('; ');
}

function totalsRows(c: ContractReport): [string, Kopecks, string?][] {
  const queuedNote = c.queued.map((p) => `${p.id} «${p.purpose}» от ${formatDate(p.stateDate)}`).join(', ');
  return [
    ['Сумма договора', c.amount],
    ['Сумма активных работ (без отменённых)', c.activeWorksTotal],
    ['Разница: сумма договора минус активные работы', c.contractMinusActive],
    ['Выплачено всего (без возвратов)', c.paidTotal],
    ['  в т.ч. за работы', c.paidOnWorks],
    ['  в т.ч. аванс без привязки к работе', c.unallocatedAdvance],
    ['  в т.ч. переплата', c.overpayment],
    ['Осталось по работам', c.remainingOnWorks],
    ['Осталось оплатить по договору (за вычетом аванса)', c.remaining],
    ['В очереди на оплату (ещё не выплачено)', c.queuedTotal, queuedNote || undefined],
  ];
}

function renderContract(c: ContractReport): string[] {
  const out: string[] = [];
  out.push(`Договор ${c.contractId} · ${c.contractor} · подписан ${formatDate(c.signedAt)}`);
  out.push('');
  out.push(
    ...table(
      ['Работа', 'Название', 'Статус на дату', 'Цена', 'Выплачено', 'Осталось', 'Примечание'],
      c.works.map((w) => [
        w.workId,
        w.title,
        workStatus(w),
        formatMoney(w.price),
        w.state === 'cancelled' ? '-' : formatMoney(w.paid),
        w.state === 'cancelled' ? '-' : formatMoney(w.remaining),
        workNote(w),
      ]),
      ['l', 'l', 'l', 'r', 'r', 'r', 'l'],
    ),
  );
  const disputedNotes = c.payments.filter((p) => p.disputedReason !== null && p.state === 'paid');
  if (disputedNotes.length > 0 || c.notices.length > 0) {
    out.push('');
    for (const p of disputedNotes) out.push(`  (!) ${p.id}, ${formatMoney(p.amount)}: ${p.disputedReason}`);
    for (const n of c.notices) out.push(`  (!) Перенос в котёл: ${n}`);
  }
  out.push('');
  out.push('  Итоги по договору');
  const rows = totalsRows(c);
  const labelWidth = Math.max(...rows.map(([l]) => l.length));
  const moneyWidth = Math.max(...rows.map(([, v]) => formatMoney(v).length));
  for (const [label, value, note] of rows) {
    out.push(`    ${label.padEnd(labelWidth)}  ${formatMoney(value).padStart(moneyWidth)}${note ? `   ${note}` : ''}`);
  }
  out.push('');
  out.push('  Платежи на дату');
  if (c.payments.length === 0) {
    out.push('    нет');
  } else {
    out.push(
      ...table(
        ['Платёж', 'Сумма', 'Состояние', 'Работа', 'Назначение'],
        c.payments.map((p) => [
          p.id,
          formatMoney(p.amount),
          `${PAYMENT_STATE[p.state]} ${formatDate(p.stateDate)}`,
          p.workId ?? 'без привязки',
          p.purpose + (p.disputedReason !== null ? '  (!) спорный' : ''),
        ]),
        ['l', 'r', 'l', 'l', 'l'],
        '    ',
      ),
    );
  }
  return out;
}

export function renderText(report: Report, warnings: readonly string[] = []): string {
  const out: string[] = [];
  out.push(`ОТЧЁТ ПО ОПЛАТАМ НА ${formatDate(report.date)} (на конец дня, включительно)`);
  out.push('Суммы в рублях. Состояние работ и платежей восстановлено по датам событий, а не по статусам выгрузки.');
  out.push('');
  if (report.contracts.length === 0) out.push('На эту дату подписанных договоров нет.');
  for (const c of report.contracts) {
    out.push('='.repeat(100));
    out.push(...renderContract(c));
    out.push('');
  }
  const t = report.totals;
  out.push('='.repeat(100));
  out.push('Всего по всем договорам');
  const rows: [string, Kopecks][] = [
    ['Выплачено (без возвратов)', t.paidTotal],
    ['  в т.ч. за работы', t.paidOnWorks],
    ['  в т.ч. аванс без привязки к работе', t.unallocatedAdvance],
    ['  в т.ч. переплата', t.overpayment],
    ['Осталось оплатить (за вычетом аванса)', t.remaining],
    ['В очереди на оплату', t.queuedTotal],
  ];
  const lw = Math.max(...rows.map(([l]) => l.length));
  const mw = Math.max(...rows.map(([, v]) => formatMoney(v).length));
  for (const [label, value] of rows) out.push(`    ${label.padEnd(lw)}  ${formatMoney(value).padStart(mw)}`);
  if (warnings.length > 0) {
    out.push('');
    out.push('Предупреждения по данным:');
    for (const w of warnings) out.push(`  - ${w}`);
  }
  return out.join('\n') + '\n';
}

/** Сумма для CSV: без разделителей тысяч, с десятичной запятой - чтобы русский Excel понял число. */
function csvMoney(value: Kopecks): string {
  return formatMoney(value).replace(/ /g, '');
}

function csvCell(value: string): string {
  return /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const CSV_HEADER = [
  'Строка',
  'Договор',
  'Подрядчик',
  'Работа',
  'Название',
  'Статус на дату',
  'Дата статуса',
  'Цена / сумма активных работ',
  'Выплачено',
  'Осталось',
  'Сумма договора',
  'Аванс без привязки',
  'Переплата',
  'В очереди',
  'Примечание',
];

/** CSV: разделитель «;», UTF-8 с BOM, CRLF - открывается в русском Excel двойным щелчком. */
export function renderCsv(report: Report): string {
  const rows: string[][] = [CSV_HEADER];
  for (const c of report.contracts) {
    for (const w of c.works) {
      const disputed = w.disputed.map((d) => `(!) спорный платёж ${d.paymentId}: ${d.reason}`);
      rows.push([
        'работа',
        c.contractId,
        c.contractor,
        w.workId,
        w.title,
        WORK_STATE[w.state],
        w.stateDate ? formatDate(w.stateDate) : '',
        csvMoney(w.price),
        w.state === 'cancelled' ? '' : csvMoney(w.paid),
        w.state === 'cancelled' ? '' : csvMoney(w.remaining),
        '',
        '',
        '',
        '',
        [workNote(w, false), ...disputed].filter(Boolean).join('; '),
      ]);
    }
    rows.push([
      'итог договора',
      c.contractId,
      c.contractor,
      '',
      '',
      '',
      '',
      csvMoney(c.activeWorksTotal),
      csvMoney(c.paidTotal),
      csvMoney(c.remaining),
      csvMoney(c.amount),
      csvMoney(c.unallocatedAdvance),
      csvMoney(c.overpayment),
      csvMoney(c.queuedTotal),
      [
        `на ${formatDate(report.date)}; выплачено за работы ${formatMoney(c.paidOnWorks)}; договор минус активные работы ${formatMoney(c.contractMinusActive)}`,
        ...c.payments.filter((p) => p.disputedReason !== null && p.state === 'paid' && p.workId === null).map((p) => `(!) спорный платёж ${p.id}: ${p.disputedReason}`),
        ...c.notices.map((n) => `(!) перенос в котёл: ${n}`),
      ].join('; '),
    ]);
  }
  return '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
