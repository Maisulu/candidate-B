/**
 * Тесты расчёта. Номера в названиях - пункты DECISIONS.md.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildReport, paymentStateOn, workStateOn, type ContractReport, type Report } from '../src/report.ts';
import { loadDataset, loadDisputed } from '../src/load.ts';
import { contract, dataset, payment, rub, work } from './helpers.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const real = loadDataset(`${ROOT}/data`).data;
const disputed = loadDisputed(`${ROOT}/config/disputed.json`);

function c(report: Report, id: string): ContractReport {
  const found = report.contracts.find((x) => x.contractId === id);
  assert.ok(found, `нет договора ${id} в отчёте`);
  return found;
}

function w(cr: ContractReport, id: string) {
  const found = cr.works.find((x) => x.workId === id);
  assert.ok(found, `нет работы ${id} в отчёте`);
  return found;
}

/** Инварианты, которые должны выполняться всегда. */
function assertInvariants(cr: ContractReport): void {
  assert.equal(cr.paidTotal, cr.paidOnWorks + cr.unallocatedAdvance + cr.overpayment, `${cr.contractId}: выплачено = за работы + аванс + переплата`);
  const diff = cr.activeWorksTotal - cr.paidTotal;
  assert.equal(cr.remaining, diff > 0n ? diff : 0n, `${cr.contractId}: осталось = max(0, активные - выплачено)`);
  assert.equal(cr.remaining, cr.remainingOnWorks - cr.unallocatedAdvance, `${cr.contractId}: осталось = остатки по работам - аванс`);
  assert.ok(cr.remaining >= 0n && cr.overpayment >= 0n && cr.unallocatedAdvance >= 0n);
  for (const wl of cr.works) {
    assert.ok(wl.remaining >= 0n, `${wl.workId}: остаток не отрицательный`);
    assert.ok(wl.paid <= wl.price, `${wl.workId}: выплачено не больше цены`);
    assert.equal(wl.paid, wl.paidLinked + wl.paidFromPool);
    if (wl.state === 'cancelled') {
      assert.equal(wl.paid, 0n);
      assert.equal(wl.remaining, 0n);
    } else {
      assert.equal(wl.remaining, wl.price - wl.paid);
    }
  }
}

describe('1. Состояние работы на дату - по датам, а не по статусу выгрузки', () => {
  test('выполнена с даты приёмки включительно (W-23 принята 11.11)', () => {
    const w23 = real.works.find((x) => x.id === 'W-23')!;
    assert.equal(workStateOn(w23, '2026-11-10'), 'planned');
    assert.equal(workStateOn(w23, '2026-11-11'), 'done');
  });

  test('отменена с даты отмены включительно, до неё - запланирована (W-13 отменена 12.10)', () => {
    const w13 = real.works.find((x) => x.id === 'W-13')!;
    assert.equal(workStateOn(w13, '2026-10-11'), 'planned');
    assert.equal(workStateOn(w13, '2026-10-12'), 'cancelled');
  });

  test('статус выгрузки игнорируется', () => {
    assert.equal(workStateOn(work('W-1', 'D-1', '1', { exportStatus: 'done' }), '2026-12-31'), 'planned');
    assert.equal(workStateOn(work('W-1', 'D-1', '1', { exportStatus: 'planned', done: '2026-01-05' }), '2026-12-31'), 'done');
  });

  test('13. и выполнена, и отменена - отмена важнее', () => {
    const both = work('W-1', 'D-1', '1', { done: '2026-01-05', cancelled: '2026-01-10' });
    assert.equal(workStateOn(both, '2026-01-07'), 'done');
    assert.equal(workStateOn(both, '2026-01-10'), 'cancelled');
  });
});

describe('1-4. Состояние платежа на дату', () => {
  test('3. возврат: P-2 выплачен 02.09, возвращён 10.09 - считается с 02.09 по 09.09 включительно', () => {
    const p2 = real.payments.find((x) => x.id === 'P-2')!;
    assert.equal(paymentStateOn(p2, '2026-09-01'), 'not_created');
    assert.equal(paymentStateOn(p2, '2026-09-02'), 'paid');
    assert.equal(paymentStateOn(p2, '2026-09-09'), 'paid');
    assert.equal(paymentStateOn(p2, '2026-09-10'), 'refunded');
    assert.equal(c(buildReport(real, '2026-09-09'), 'D-1').paidTotal, rub('350000'));
    assert.equal(c(buildReport(real, '2026-09-10'), 'D-1').paidTotal, rub('300000'));
  });

  test('4. очередь: P-4 заведён 01.11, не выплачен - в очереди на 10.11, на 31.10 его ещё нет', () => {
    const p4 = real.payments.find((x) => x.id === 'P-4')!;
    assert.equal(paymentStateOn(p4, '2026-10-31'), 'not_created');
    assert.equal(paymentStateOn(p4, '2026-11-10'), 'queued');
    const on1110 = c(buildReport(real, '2026-11-10'), 'D-1');
    assert.equal(on1110.queuedTotal, rub('150000'));
    assert.deepEqual(on1110.queued.map((p) => p.id), ['P-4']);
    assert.equal(on1110.paidTotal, rub('315000'), 'очередь не входит в выплачено');
    assert.equal(c(buildReport(real, '2026-10-31'), 'D-1').queuedTotal, 0n);
  });

  test('4. платёж, выплаченный после даты отчёта, на дату отчёта в очереди (статус выгрузки paid не важен)', () => {
    const p = payment('P-1', 'D-1', '10', { created: '2026-01-01', paid: '2026-02-01', exportStatus: 'paid' });
    assert.equal(paymentStateOn(p, '2026-01-31'), 'queued');
    assert.equal(paymentStateOn(p, '2026-02-01'), 'paid');
  });

  test('1. платёж, заведённый после даты отчёта, не виден: P-8 от 12.11 на 10.11', () => {
    const d2 = c(buildReport(real, '2026-11-10'), 'D-2');
    assert.ok(!d2.payments.some((p) => p.id === 'P-8'));
    assert.equal(d2.paidTotal, rub('75000'));
  });
});

describe('5-7. Распределение платежей по работам', () => {
  test('5. привязанный платёж идёт на свою работу, даже если она ещё не выполнена', () => {
    const r = buildReport(
      dataset({
        contracts: [contract('D-1', '300')],
        works: [work('W-1', 'D-1', '100', { done: '2026-01-02' }), work('W-2', 'D-1', '200')],
        payments: [payment('P-1', 'D-1', '50', { work: 'W-2', paid: '2026-01-03' })],
      }),
      '2026-01-10',
    );
    const cr = c(r, 'D-1');
    assert.equal(w(cr, 'W-2').paidLinked, rub('50'));
    assert.equal(w(cr, 'W-2').remaining, rub('150'));
    assert.equal(w(cr, 'W-1').paid, 0n, 'привязанный платёж не уходит на другую работу');
    assertInvariants(cr);
  });

  test('6. без привязки - по порядку даты приёмки, а не порядку в файле или номеру', () => {
    const r = buildReport(
      dataset({
        contracts: [contract('D-1', '300')],
        works: [
          work('W-1', 'D-1', '100', { done: '2026-03-01' }),
          work('W-2', 'D-1', '100', { done: '2026-01-01' }),
          work('W-3', 'D-1', '100', { done: '2026-02-01' }),
        ],
        payments: [payment('P-1', 'D-1', '150', { paid: '2026-01-01' })],
      }),
      '2026-12-31',
    );
    const cr = c(r, 'D-1');
    assert.equal(w(cr, 'W-2').paid, rub('100'));
    assert.equal(w(cr, 'W-3').paid, rub('50'), 'частично закрыта');
    assert.equal(w(cr, 'W-1').paid, 0n);
    assert.equal(cr.unallocatedAdvance, 0n);
    assertInvariants(cr);
  });

  test('6. при одинаковой дате приёмки - по номеру работы (W-2 раньше W-10)', () => {
    const r = buildReport(
      dataset({
        contracts: [contract('D-1', '200')],
        works: [work('W-10', 'D-1', '100', { done: '2026-01-01' }), work('W-2', 'D-1', '100', { done: '2026-01-01' })],
        payments: [payment('P-1', 'D-1', '100', { paid: '2026-01-01' })],
      }),
      '2026-01-01',
    );
    const cr = c(r, 'D-1');
    assert.equal(w(cr, 'W-2').paid, rub('100'));
    assert.equal(w(cr, 'W-10').paid, 0n);
  });

  test('6. остаток после выполненных работ - аванс без привязки, на запланированные не размазывается', () => {
    const cr = c(buildReport(real, '2026-11-10'), 'D-2');
    assert.equal(w(cr, 'W-21').paid, rub('20000'));
    assert.equal(w(cr, 'W-22').paid, rub('30000'));
    assert.equal(w(cr, 'W-23').state, 'planned');
    assert.equal(w(cr, 'W-23').paid, 0n);
    assert.equal(w(cr, 'W-23').remaining, rub('40000'), '7. у запланированной работы остаётся полная цена');
    assert.equal(cr.unallocatedAdvance, rub('25000'));
    assert.equal(cr.remaining, rub('15000'), '7. аванс учтён в остатке по договору');
    assertInvariants(cr);
  });

  test('6. аванс до первой приёмки целиком висит без привязки', () => {
    const cr = c(buildReport(real, '2026-09-10'), 'D-1');
    assert.equal(cr.paidOnWorks, 0n);
    assert.equal(cr.unallocatedAdvance, rub('300000'));
    assertInvariants(cr);
  });

  test('5+6. привязанный платёж и платёж без привязки на одной работе (W-14: 15 000 + 85 000)', () => {
    const cr = c(buildReport(real, '2026-11-10', disputed), 'D-1');
    const w14 = w(cr, 'W-14');
    assert.equal(w14.paidLinked, rub('15000'));
    assert.equal(w14.paidFromPool, rub('85000'));
    assert.equal(w14.paid, rub('100000'));
    assert.equal(w14.remaining, 0n);
  });

  test('9. привязанный платёж больше цены работы - излишек уходит в котёл договора', () => {
    const r = buildReport(
      dataset({
        contracts: [contract('D-1', '200')],
        works: [work('W-1', 'D-1', '100', { done: '2026-01-02' }), work('W-2', 'D-1', '100', { done: '2026-01-01' })],
        payments: [payment('P-1', 'D-1', '130', { work: 'W-1', paid: '2026-01-01' })],
      }),
      '2026-01-10',
    );
    const cr = c(r, 'D-1');
    assert.equal(w(cr, 'W-1').paidLinked, rub('100'));
    assert.equal(w(cr, 'W-1').remaining, 0n);
    assert.equal(w(cr, 'W-2').paidFromPool, rub('30'));
    assertInvariants(cr);
    assert.equal(cr.notices.length, 1, 'излишек привязанного платежа - с предупреждением');
    assert.match(cr.notices[0]!, /W-1.*130,00.*100,00.*30,00.*котёл/);
  });

  test('на реальных данных переносов в котёл нет - предупреждений нет', () => {
    for (const date of ['2026-09-10', '2026-11-10', '2026-11-12']) {
      for (const cr of buildReport(real, date).contracts) assert.deepEqual(cr.notices, [], `${cr.contractId} на ${date}`);
    }
  });
});

describe('8. Отменённые работы', () => {
  test('видны в отчёте, но не входят в сумму активных работ и в «осталось»; разница с договором показана', () => {
    const cr = c(buildReport(real, '2026-11-10'), 'D-1');
    const w13 = w(cr, 'W-13');
    assert.equal(w13.state, 'cancelled');
    assert.equal(w13.stateDate, '2026-10-12');
    assert.equal(w13.price, rub('100000'));
    assert.equal(w13.remaining, 0n);
    assert.equal(cr.amount, rub('600000'));
    assert.equal(cr.activeWorksTotal, rub('500000'));
    assert.equal(cr.contractMinusActive, rub('100000'));
    assert.equal(cr.remaining, rub('185000'));
  });

  test('до даты отмены работа считается активной', () => {
    const cr = c(buildReport(real, '2026-10-11'), 'D-1');
    assert.equal(w(cr, 'W-13').state, 'planned');
    assert.equal(cr.activeWorksTotal, rub('600000'));
    assert.equal(cr.contractMinusActive, 0n);
  });

  test('деньги, привязанные к отменённой работе, уходят в котёл: сначала на выполненные, остаток - аванс', () => {
    const data = dataset({
      contracts: [contract('D-1', '300')],
      works: [
        work('W-1', 'D-1', '100', { done: '2026-01-05' }),
        work('W-2', 'D-1', '100', { cancelled: '2026-01-10' }),
        work('W-3', 'D-1', '100'),
      ],
      payments: [payment('P-1', 'D-1', '150', { work: 'W-2', paid: '2026-01-01' })],
    });
    const before = c(buildReport(data, '2026-01-09'), 'D-1');
    assert.equal(w(before, 'W-2').paidLinked, rub('100'), 'до отмены деньги на своей работе');
    assert.equal(w(before, 'W-1').paidFromPool, rub('50'), 'излишек сверх цены - на выполненную');

    const after = c(buildReport(data, '2026-01-10'), 'D-1');
    assert.equal(w(after, 'W-2').paid, 0n);
    assert.equal(w(after, 'W-1').paidFromPool, rub('100'));
    assert.equal(after.unallocatedAdvance, rub('50'));
    assert.equal(w(after, 'W-3').paid, 0n);
    assertInvariants(before);
    assertInvariants(after);
  });

  test('перенос денег с отменённой работы в котёл не проходит молча - есть предупреждение', () => {
    const data = dataset({
      contracts: [contract('D-1', '200')],
      works: [work('W-1', 'D-1', '100', { done: '2026-01-05' }), work('W-2', 'D-1', '100', { cancelled: '2026-01-10' })],
      payments: [payment('P-1', 'D-1', '60', { work: 'W-2', paid: '2026-01-01' })],
    });
    assert.deepEqual(c(buildReport(data, '2026-01-09'), 'D-1').notices, [], 'до отмены предупреждения нет');
    const notices = c(buildReport(data, '2026-01-10'), 'D-1').notices;
    assert.equal(notices.length, 1);
    assert.match(notices[0]!, /P-1.*60,00.*W-2.*отменена 10\.01\.2026.*котёл/);
  });
});

describe('10. Переплата', () => {
  test('«осталось» не бывает отрицательным, излишек - отдельной строкой (D-2 на 12.11: 95 000 при 90 000)', () => {
    const cr = c(buildReport(real, '2026-11-12'), 'D-2');
    assert.equal(cr.paidTotal, rub('95000'));
    assert.equal(cr.activeWorksTotal, rub('90000'));
    assert.equal(cr.paidOnWorks, rub('90000'));
    assert.equal(cr.overpayment, rub('5000'));
    assert.equal(cr.unallocatedAdvance, 0n, 'переплата не входит в аванс');
    assert.equal(cr.remaining, 0n);
    assertInvariants(cr);
  });

  test('переплата при незакрытых запланированных работах: аванс покрывает их, излишек - переплата', () => {
    const r = buildReport(
      dataset({
        contracts: [contract('D-1', '200')],
        works: [work('W-1', 'D-1', '100', { done: '2026-01-01' }), work('W-2', 'D-1', '100')],
        payments: [payment('P-1', 'D-1', '250', { paid: '2026-01-01' })],
      }),
      '2026-01-10',
    );
    const cr = c(r, 'D-1');
    assert.equal(w(cr, 'W-2').remaining, rub('100'));
    assert.equal(cr.unallocatedAdvance, rub('100'));
    assert.equal(cr.overpayment, rub('50'));
    assert.equal(cr.remaining, 0n);
    assertInvariants(cr);
  });
});

describe('11. Спорные платежи', () => {
  test('P-3 считается оплатой W-14 и помечен как спорный с причиной', () => {
    const cr = c(buildReport(real, '2026-11-10', disputed), 'D-1');
    const w14 = w(cr, 'W-14');
    assert.equal(w14.disputed.length, 1);
    assert.equal(w14.disputed[0]!.paymentId, 'P-3');
    assert.match(w14.disputed[0]!.reason, /Материалы/i);
    assert.equal(w14.paidLinked, rub('15000'));
    assert.ok(cr.payments.find((p) => p.id === 'P-3')!.disputedReason);
    for (const other of cr.works.filter((x) => x.workId !== 'W-14')) assert.deepEqual(other.disputed, []);
  });

  test('P-7 «Доплата» без привязки: помечен спорным в платежах договора, но учтён как обычный платёж', () => {
    const cr = c(buildReport(real, '2026-11-10', disputed), 'D-2');
    const p7 = cr.payments.find((p) => p.id === 'P-7')!;
    assert.match(p7.disputedReason ?? '', /Доплата/);
    assert.equal(cr.paidTotal, rub('75000'), 'пометка не меняет цифры');
    assert.equal(cr.remaining, rub('15000'));
    for (const wl of cr.works) assert.deepEqual(wl.disputed, [], 'платёж без привязки не помечает работы');
  });

  test('без списка спорных пометок нет, а цифры те же', () => {
    const plain = c(buildReport(real, '2026-11-10'), 'D-1');
    const marked = c(buildReport(real, '2026-11-10', disputed), 'D-1');
    assert.deepEqual(w(plain, 'W-14').disputed, []);
    assert.equal(plain.paidTotal, marked.paidTotal);
    assert.equal(plain.remaining, marked.remaining);
  });

  test('спорный платёж, ещё не выплаченный на дату, не помечает работу', () => {
    const cr = c(buildReport(real, '2026-10-24', disputed), 'D-1');
    assert.deepEqual(w(cr, 'W-14').disputed, []);
  });
});

test('14. договор, подписанный после даты отчёта, не показывается', () => {
  const r = buildReport(real, '2026-09-19');
  assert.deepEqual(r.contracts.map((x) => x.contractId), ['D-1']);
});

describe('Отчёт на 10.11.2026 по реальным данным целиком', () => {
  const report = buildReport(real, '2026-11-10', disputed);

  test('D-1 по работам', () => {
    const cr = c(report, 'D-1');
    const rows = cr.works.map((x) => [x.workId, x.state, x.price, x.paid, x.remaining]);
    assert.deepEqual(rows, [
      ['W-11', 'done', rub('100000'), rub('100000'), 0n],
      ['W-12', 'done', rub('100000'), rub('100000'), 0n],
      ['W-13', 'cancelled', rub('100000'), 0n, 0n],
      ['W-14', 'done', rub('100000'), rub('100000'), 0n],
      ['W-15', 'planned', rub('100000'), 0n, rub('100000')],
      ['W-16', 'planned', rub('100000'), 0n, rub('100000')],
    ]);
  });

  test('D-1 итоги', () => {
    const cr = c(report, 'D-1');
    assert.equal(cr.amount, rub('600000'));
    assert.equal(cr.activeWorksTotal, rub('500000'));
    assert.equal(cr.contractMinusActive, rub('100000'));
    assert.equal(cr.paidTotal, rub('315000'));
    assert.equal(cr.paidOnWorks, rub('300000'));
    assert.equal(cr.unallocatedAdvance, rub('15000'));
    assert.equal(cr.overpayment, 0n);
    assert.equal(cr.remainingOnWorks, rub('200000'));
    assert.equal(cr.remaining, rub('185000'));
    assert.equal(cr.queuedTotal, rub('150000'));
    assertInvariants(cr);
  });

  test('D-2 по работам и итоги', () => {
    const cr = c(report, 'D-2');
    const rows = cr.works.map((x) => [x.workId, x.state, x.price, x.paid, x.remaining]);
    assert.deepEqual(rows, [
      ['W-21', 'done', rub('20000'), rub('20000'), 0n],
      ['W-22', 'done', rub('30000'), rub('30000'), 0n],
      ['W-23', 'planned', rub('40000'), 0n, rub('40000')],
    ]);
    assert.equal(cr.amount, rub('90000'));
    assert.equal(cr.activeWorksTotal, rub('90000'));
    assert.equal(cr.contractMinusActive, 0n);
    assert.equal(cr.paidTotal, rub('75000'));
    assert.equal(cr.paidOnWorks, rub('50000'));
    assert.equal(cr.unallocatedAdvance, rub('25000'));
    assert.equal(cr.overpayment, 0n);
    assert.equal(cr.remaining, rub('15000'));
    assert.equal(cr.queuedTotal, 0n);
    assertInvariants(cr);
  });

  test('состояние каждого платежа на дату', () => {
    const states = report.contracts.flatMap((x) => x.payments.map((p) => `${p.id}:${p.state}`));
    assert.deepEqual(states, ['P-1:paid', 'P-2:refunded', 'P-3:paid', 'P-4:queued', 'P-5:paid', 'P-6:paid', 'P-7:paid']);
  });

  test('общий итог по всем договорам', () => {
    assert.equal(report.totals.paidTotal, rub('390000'));
    assert.equal(report.totals.remaining, rub('200000'));
    assert.equal(report.totals.queuedTotal, rub('150000'));
    assert.equal(report.totals.unallocatedAdvance, rub('40000'));
    assert.equal(report.totals.overpayment, 0n);
  });
});

test('инварианты держатся на каждую дату с августа по декабрь 2026', () => {
  for (let day = Date.UTC(2026, 7, 20); day <= Date.UTC(2026, 11, 31); day += 86400000) {
    const date = new Date(day).toISOString().slice(0, 10);
    for (const cr of buildReport(real, date, disputed).contracts) assertInvariants(cr);
  }
});
