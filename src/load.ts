import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsvRecords } from './csv.ts';
import { parseIsoDate } from './dates.ts';
import { parseMoney, sum } from './money.ts';
import type { Contract, Dataset, DisputedPayments, Payment, Work } from './model.ts';

export interface LoadResult {
  data: Dataset;
  /** Расхождения, которые не мешают расчёту (расчёт идёт по датам). */
  warnings: string[];
}

export interface CsvTexts {
  contracts: string;
  works: string;
  payments: string;
}

function optDate(value: string | undefined): string | null {
  return value ? parseIsoDate(value) : null;
}

function withContext<T>(where: string, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    throw new Error(`${where}: ${(e as Error).message}`);
  }
}

function checkUnique(ids: string[], what: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (!id) throw new Error(`${what}: пустой номер`);
    if (seen.has(id)) throw new Error(`${what}: номер ${id} встречается дважды`);
    seen.add(id);
  }
}

export function parseDataset(texts: CsvTexts): LoadResult {
  const warnings: string[] = [];

  const contracts: Contract[] = parseCsvRecords(texts.contracts, ['contract_id', 'contractor', 'amount', 'signed_at'], 'contracts.csv').map((r) =>
    withContext(`contracts.csv, ${r.contract_id}`, () => ({
      id: r.contract_id!,
      contractor: r.contractor!,
      amount: parseMoney(r.amount!),
      signedAt: parseIsoDate(r.signed_at!),
    })),
  );

  const works: Work[] = parseCsvRecords(
    texts.works,
    ['work_id', 'contract_id', 'title', 'price', 'status', 'completed_at', 'cancelled_at'],
    'works.csv',
  ).map((r) =>
    withContext(`works.csv, ${r.work_id}`, () => ({
      id: r.work_id!,
      contractId: r.contract_id!,
      title: r.title!,
      price: parseMoney(r.price!),
      exportStatus: r.status!,
      completedAt: optDate(r.completed_at),
      cancelledAt: optDate(r.cancelled_at),
    })),
  );

  const payments: Payment[] = parseCsvRecords(
    texts.payments,
    ['payment_id', 'contract_id', 'work_id', 'purpose', 'amount', 'status', 'created_at', 'paid_at', 'refunded_at'],
    'payments.csv',
  ).map((r) =>
    withContext(`payments.csv, ${r.payment_id}`, () => ({
      id: r.payment_id!,
      contractId: r.contract_id!,
      workId: r.work_id ? r.work_id : null,
      purpose: r.purpose!,
      amount: parseMoney(r.amount!),
      exportStatus: r.status!,
      createdAt: parseIsoDate(r.created_at!),
      paidAt: optDate(r.paid_at),
      refundedAt: optDate(r.refunded_at),
    })),
  );

  checkUnique(contracts.map((c) => c.id), 'contracts.csv');
  checkUnique(works.map((w) => w.id), 'works.csv');
  checkUnique(payments.map((p) => p.id), 'payments.csv');

  const contractIds = new Set(contracts.map((c) => c.id));
  const workById = new Map(works.map((w) => [w.id, w]));

  for (const w of works) {
    if (!contractIds.has(w.contractId)) throw new Error(`works.csv, ${w.id}: нет договора ${w.contractId}`);
    if (w.completedAt && w.cancelledAt) {
      warnings.push(`${w.id}: есть и дата приёмки, и дата отмены; считаем отменённой с ${w.cancelledAt}`);
    }
    const expected = w.cancelledAt ? 'cancelled' : w.completedAt ? 'done' : 'planned';
    if (w.exportStatus !== expected) {
      warnings.push(`${w.id}: статус в выгрузке "${w.exportStatus}", а по датам выходит "${expected}"`);
    }
  }

  for (const p of payments) {
    if (!contractIds.has(p.contractId)) throw new Error(`payments.csv, ${p.id}: нет договора ${p.contractId}`);
    if (p.workId !== null) {
      const w = workById.get(p.workId);
      if (!w) throw new Error(`payments.csv, ${p.id}: нет работы ${p.workId}`);
      if (w.contractId !== p.contractId) {
        throw new Error(`payments.csv, ${p.id}: работа ${p.workId} относится к договору ${w.contractId}, а не ${p.contractId}`);
      }
    }
    if (p.refundedAt && !p.paidAt) throw new Error(`payments.csv, ${p.id}: есть дата возврата, но нет даты оплаты`);
    if (p.refundedAt && p.paidAt && p.refundedAt < p.paidAt) {
      warnings.push(`${p.id}: дата возврата ${p.refundedAt} раньше даты оплаты ${p.paidAt}`);
    }
    if (p.paidAt && p.paidAt < p.createdAt) {
      warnings.push(`${p.id}: дата оплаты ${p.paidAt} раньше даты заведения ${p.createdAt}`);
    }
    const expected = p.refundedAt ? 'refunded' : p.paidAt ? 'paid' : 'queued';
    if (p.exportStatus !== expected) {
      warnings.push(`${p.id}: статус в выгрузке "${p.exportStatus}", а по датам выходит "${expected}"`);
    }
  }

  for (const c of contracts) {
    const worksTotal = sum(works.filter((w) => w.contractId === c.id).map((w) => w.price));
    if (worksTotal !== c.amount) {
      warnings.push(`${c.id}: сумма договора не равна сумме всех его работ (включая отменённые)`);
    }
  }

  return { data: { contracts, works, payments }, warnings };
}

export function loadDataset(dir: string): LoadResult {
  const read = (name: string) => readFileSync(join(dir, name), 'utf8');
  return parseDataset({
    contracts: read('contracts.csv'),
    works: read('works.csv'),
    payments: read('payments.csv'),
  });
}

/** config/disputed.json: [{ "payment_id": "P-3", "reason": "..." }] */
export function parseDisputed(json: string): DisputedPayments {
  const raw: unknown = JSON.parse(json);
  if (!Array.isArray(raw)) throw new Error('disputed.json: ожидается массив');
  const map = new Map<string, string>();
  for (const item of raw) {
    const id = (item as { payment_id?: unknown }).payment_id;
    const reason = (item as { reason?: unknown }).reason;
    if (typeof id !== 'string' || typeof reason !== 'string') {
      throw new Error('disputed.json: у каждой записи должны быть строки payment_id и reason');
    }
    map.set(id, reason);
  }
  return map;
}

export function loadDisputed(path: string): DisputedPayments {
  return parseDisputed(readFileSync(path, 'utf8'));
}
