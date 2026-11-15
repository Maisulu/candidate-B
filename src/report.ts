/**
 * Расчёт отчёта на дату. Чистая функция: данные + дата -> отчёт, без ввода-вывода.
 * Номера правил в комментариях - пункты DECISIONS.md.
 */
import { formatDate, happenedBy, type IsoDate } from './dates.ts';
import { formatMoney, max, min, sum, type Kopecks } from './money.ts';
import type { Dataset, DisputedPayments, Payment, Work } from './model.ts';

export type WorkState = 'done' | 'planned' | 'cancelled';
export type PaymentState = 'not_created' | 'queued' | 'paid' | 'refunded';

export interface DisputedMark {
  paymentId: string;
  reason: string;
}

export interface WorkLine {
  workId: string;
  title: string;
  price: Kopecks;
  state: WorkState;
  /** Дата приёмки или отмены, если они уже были на дату отчёта. */
  stateDate: IsoDate | null;
  /** Привязанные к этой работе платежи (не больше цены). */
  paidLinked: Kopecks;
  /** Часть платежей без привязки, закрывшая эту работу. */
  paidFromPool: Kopecks;
  paid: Kopecks;
  /** Цена минус выплачено; у отменённой - 0 (она не к оплате). */
  remaining: Kopecks;
  disputed: DisputedMark[];
}

export interface PaymentLine {
  id: string;
  workId: string | null;
  purpose: string;
  amount: Kopecks;
  state: Exclude<PaymentState, 'not_created'>;
  /** Дата события, определившего состояние: возврата, оплаты или заведения. */
  stateDate: IsoDate;
  disputedReason: string | null;
}

export interface ContractReport {
  contractId: string;
  contractor: string;
  signedAt: IsoDate;
  /** Сумма договора из contracts.csv. */
  amount: Kopecks;
  /** Сумма цен работ, не отменённых на дату. */
  activeWorksTotal: Kopecks;
  /** Сумма договора минус сумма активных работ (отменённые работы и нераспределённая часть договора). */
  contractMinusActive: Kopecks;
  /** Всё, что выплачено на дату и не возвращено. */
  paidTotal: Kopecks;
  /** Из выплаченного - закрыто работ. */
  paidOnWorks: Kopecks;
  /** Из выплаченного - аванс, не относящийся ни к одной работе. */
  unallocatedAdvance: Kopecks;
  /** Из выплаченного - сверх суммы активных работ. */
  overpayment: Kopecks;
  /** Сумма остатков по активным работам. */
  remainingOnWorks: Kopecks;
  /** Осталось оплатить по договору с учётом аванса: max(0, активные работы - выплачено). */
  remaining: Kopecks;
  /** Заведены, но не выплачены на дату. В «выплачено» не входят. */
  queuedTotal: Kopecks;
  queued: PaymentLine[];
  /** Все платежи, существующие на дату. */
  payments: PaymentLine[];
  works: WorkLine[];
  /** П. 8, 9: случаи, когда привязанные деньги перенесены в общий котёл договора. Требуют проверки. */
  notices: string[];
}

export interface ReportTotals {
  amount: Kopecks;
  activeWorksTotal: Kopecks;
  paidTotal: Kopecks;
  paidOnWorks: Kopecks;
  unallocatedAdvance: Kopecks;
  overpayment: Kopecks;
  remaining: Kopecks;
  queuedTotal: Kopecks;
}

export interface Report {
  date: IsoDate;
  contracts: ContractReport[];
  totals: ReportTotals;
}

const byNaturalId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id, 'en', { numeric: true });

/** П. 1, 13: состояние работы на дату только по датам; отмена важнее приёмки. */
export function workStateOn(work: Work, date: IsoDate): WorkState {
  if (happenedBy(work.cancelledAt, date)) return 'cancelled';
  if (happenedBy(work.completedAt, date)) return 'done';
  return 'planned';
}

/** П. 1, 3, 4: состояние платежа на дату только по датам. */
export function paymentStateOn(payment: Payment, date: IsoDate): PaymentState {
  if (happenedBy(payment.paidAt, date)) {
    return happenedBy(payment.refundedAt, date) ? 'refunded' : 'paid';
  }
  if (happenedBy(payment.createdAt, date)) return 'queued';
  return 'not_created';
}

function paymentStateDate(p: Payment, state: PaymentLine['state']): IsoDate {
  if (state === 'refunded') return p.refundedAt!;
  if (state === 'paid') return p.paidAt!;
  return p.createdAt;
}

export function buildReport(data: Dataset, date: IsoDate, disputed: DisputedPayments = new Map()): Report {
  const contracts = data.contracts
    .filter((c) => happenedBy(c.signedAt, date)) // п. 14
    .sort(byNaturalId)
    .map((contract): ContractReport => {
      const works = data.works.filter((w) => w.contractId === contract.id).sort(byNaturalId);
      const stateOf = new Map(works.map((w) => [w.id, workStateOn(w, date)]));

      const payments: PaymentLine[] = [];
      for (const p of data.payments.filter((x) => x.contractId === contract.id).sort(byNaturalId)) {
        const state = paymentStateOn(p, date);
        if (state === 'not_created') continue;
        payments.push({
          id: p.id,
          workId: p.workId,
          purpose: p.purpose,
          amount: p.amount,
          state,
          stateDate: paymentStateDate(p, state),
          disputedReason: disputed.get(p.id) ?? null,
        });
      }
      const paid = payments.filter((p) => p.state === 'paid');

      // п. 5, 8: привязанные платежи - на свою работу, если она не отменена; иначе в котёл
      let pool: Kopecks = 0n;
      const notices: string[] = [];
      const workById = new Map(works.map((w) => [w.id, w]));
      const linkedRaw = new Map<string, Kopecks>();
      const disputedByWork = new Map<string, DisputedMark[]>();
      for (const p of paid) {
        if (p.workId !== null && stateOf.get(p.workId) === 'cancelled') {
          notices.push(
            `${p.id} (${formatMoney(p.amount)}) привязан к работе ${p.workId}, которая отменена ` +
              `${formatDate(workById.get(p.workId)!.cancelledAt!)}; деньги перенесены в общий котёл договора. ` +
              'Проверьте, не должен ли подрядчик их вернуть.',
          );
        }
        if (p.workId !== null && stateOf.get(p.workId) !== 'cancelled') {
          linkedRaw.set(p.workId, (linkedRaw.get(p.workId) ?? 0n) + p.amount);
          if (p.disputedReason !== null) {
            const marks = disputedByWork.get(p.workId) ?? [];
            marks.push({ paymentId: p.id, reason: p.disputedReason });
            disputedByWork.set(p.workId, marks);
          }
        } else {
          pool += p.amount;
        }
      }

      // п. 9: привязанное сверх цены - в котёл
      const paidLinked = new Map<string, Kopecks>();
      for (const w of works) {
        if (stateOf.get(w.id) === 'cancelled') continue;
        const raw = linkedRaw.get(w.id) ?? 0n;
        const applied = min(raw, w.price);
        paidLinked.set(w.id, applied);
        pool += raw - applied;
        if (raw > applied) {
          notices.push(
            `К работе ${w.id} привязано ${formatMoney(raw)} при цене ${formatMoney(w.price)}; ` +
              `излишек ${formatMoney(raw - applied)} перенесён в общий котёл договора. Возможно, ошибка учёта.`,
          );
        }
      }

      // п. 6: котёл - на выполненные работы по дате приёмки (при равенстве - по номеру), каждую до цены
      const paidFromPool = new Map<string, Kopecks>();
      const doneInOrder = works
        .filter((w) => stateOf.get(w.id) === 'done')
        .sort((a, b) => (a.completedAt! < b.completedAt! ? -1 : a.completedAt! > b.completedAt! ? 1 : byNaturalId(a, b)));
      for (const w of doneInOrder) {
        const take = min(pool, w.price - paidLinked.get(w.id)!);
        paidFromPool.set(w.id, take);
        pool -= take;
      }

      const workLines: WorkLine[] = works.map((w) => {
        const state = stateOf.get(w.id)!;
        const linked = paidLinked.get(w.id) ?? 0n;
        const fromPool = paidFromPool.get(w.id) ?? 0n;
        const paidOnWork = linked + fromPool;
        return {
          workId: w.id,
          title: w.title,
          price: w.price,
          state,
          stateDate: state === 'cancelled' ? w.cancelledAt : state === 'done' ? w.completedAt : null,
          paidLinked: linked,
          paidFromPool: fromPool,
          paid: paidOnWork,
          remaining: state === 'cancelled' ? 0n : w.price - paidOnWork, // п. 7, 8
          disputed: disputedByWork.get(w.id) ?? [],
        };
      });

      const active = workLines.filter((w) => w.state !== 'cancelled');
      const activeWorksTotal = sum(active.map((w) => w.price));
      const paidTotal = sum(paid.map((p) => p.amount));
      const paidOnWorks = sum(workLines.map((w) => w.paid));
      // п. 10: переплата - всё сверх суммы активных работ; она всегда целиком сидит в котле
      const overpayment = max(0n, paidTotal - activeWorksTotal);
      if (overpayment > pool) throw new Error(`${contract.id}: внутренняя ошибка распределения`);
      const unallocatedAdvance = pool - overpayment;
      const queued = payments.filter((p) => p.state === 'queued');

      return {
        contractId: contract.id,
        contractor: contract.contractor,
        signedAt: contract.signedAt,
        amount: contract.amount,
        activeWorksTotal,
        contractMinusActive: contract.amount - activeWorksTotal,
        paidTotal,
        paidOnWorks,
        unallocatedAdvance,
        overpayment,
        remainingOnWorks: sum(active.map((w) => w.remaining)),
        remaining: max(0n, activeWorksTotal - paidTotal),
        queuedTotal: sum(queued.map((p) => p.amount)),
        queued,
        payments,
        works: workLines,
        notices,
      };
    });

  const total = (pick: (c: ContractReport) => Kopecks) => sum(contracts.map(pick));
  return {
    date,
    contracts,
    totals: {
      amount: total((c) => c.amount),
      activeWorksTotal: total((c) => c.activeWorksTotal),
      paidTotal: total((c) => c.paidTotal),
      paidOnWorks: total((c) => c.paidOnWorks),
      unallocatedAdvance: total((c) => c.unallocatedAdvance),
      overpayment: total((c) => c.overpayment),
      remaining: total((c) => c.remaining),
      queuedTotal: total((c) => c.queuedTotal),
    },
  };
}
