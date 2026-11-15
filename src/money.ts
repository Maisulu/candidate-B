/**
 * Деньги храним в целых копейках (bigint). Дробные числа не используются нигде.
 */
export type Kopecks = bigint;

const MONEY_RE = /^(\d+)(?:\.(\d{1,2}))?$/;

/** "300000.00" -> 30000000n. Отрицательные суммы и больше двух знаков после точки - ошибка. */
export function parseMoney(text: string): Kopecks {
  const s = text.trim();
  const m = MONEY_RE.exec(s);
  if (!m) {
    throw new Error(`Некорректная сумма: "${text}"`);
  }
  const rubles = BigInt(m[1]!);
  const frac = (m[2] ?? '').padEnd(2, '0');
  return rubles * 100n + BigInt(frac);
}

/** 30000000n -> "300 000,00" (неразрывные пробелы не используем, чтобы таблица была предсказуемой). */
export function formatMoney(value: Kopecks): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const rubles = (abs / 100n).toString();
  const kop = (abs % 100n).toString().padStart(2, '0');
  const grouped = rubles.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${negative ? '-' : ''}${grouped},${kop}`;
}

export function sum(values: Iterable<Kopecks>): Kopecks {
  let total = 0n;
  for (const v of values) total += v;
  return total;
}

export function min(a: Kopecks, b: Kopecks): Kopecks {
  return a < b ? a : b;
}

export function max(a: Kopecks, b: Kopecks): Kopecks {
  return a > b ? a : b;
}
