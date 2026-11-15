import type { Kopecks } from './money.ts';
import type { IsoDate } from './dates.ts';

export interface Contract {
  id: string;
  contractor: string;
  amount: Kopecks;
  signedAt: IsoDate;
}

export interface Work {
  id: string;
  contractId: string;
  title: string;
  price: Kopecks;
  /** Статус на момент выгрузки. В расчёте не участвует, только сверяется с датами. */
  exportStatus: string;
  completedAt: IsoDate | null;
  cancelledAt: IsoDate | null;
}

export interface Payment {
  id: string;
  contractId: string;
  workId: string | null;
  purpose: string;
  amount: Kopecks;
  /** Статус на момент выгрузки. В расчёте не участвует, только сверяется с датами. */
  exportStatus: string;
  createdAt: IsoDate;
  paidAt: IsoDate | null;
  refundedAt: IsoDate | null;
}

export interface Dataset {
  contracts: Contract[];
  works: Work[];
  payments: Payment[];
}

/** Спорные платежи: id платежа -> причина. */
export type DisputedPayments = ReadonlyMap<string, string>;
