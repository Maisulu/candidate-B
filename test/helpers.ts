import { parseMoney } from '../src/money.ts';
import type { Contract, Dataset, Payment, Work } from '../src/model.ts';

/** Рубли строкой -> копейки. Строка, а не число, чтобы в тестах тоже не было float. */
export const rub = (s: string): bigint => parseMoney(s);

export function contract(id: string, amount: string, signedAt = '2026-01-01'): Contract {
  return { id, contractor: `Подрядчик ${id}`, amount: rub(amount), signedAt };
}

export function work(
  id: string,
  contractId: string,
  price: string,
  opts: { done?: string; cancelled?: string; exportStatus?: string } = {},
): Work {
  return {
    id,
    contractId,
    title: `Работа ${id}`,
    price: rub(price),
    exportStatus: opts.exportStatus ?? 'planned',
    completedAt: opts.done ?? null,
    cancelledAt: opts.cancelled ?? null,
  };
}

export function payment(
  id: string,
  contractId: string,
  amount: string,
  opts: { work?: string; created?: string; paid?: string; refunded?: string; exportStatus?: string; purpose?: string } = {},
): Payment {
  return {
    id,
    contractId,
    workId: opts.work ?? null,
    purpose: opts.purpose ?? 'Оплата',
    amount: rub(amount),
    exportStatus: opts.exportStatus ?? 'paid',
    createdAt: opts.created ?? opts.paid ?? '2026-01-01',
    paidAt: opts.paid ?? null,
    refundedAt: opts.refunded ?? null,
  };
}

export function dataset(parts: Partial<Dataset>): Dataset {
  return { contracts: parts.contracts ?? [], works: parts.works ?? [], payments: parts.payments ?? [] };
}
