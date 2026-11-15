/**
 * Даты храним строками ISO "YYYY-MM-DD": такие строки сравниваются лексикографически
 * в правильном порядке, а часовые пояса не нужны (в данных только даты).
 */
export type IsoDate = string;

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const RU_RE = /^(\d{2})\.(\d{2})\.(\d{4})$/;

function isRealDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  const daysInMonth = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= daysInMonth[m - 1]!;
}

/** Строгий разбор даты из данных: только "YYYY-MM-DD". */
export function parseIsoDate(text: string): IsoDate {
  const s = text.trim();
  const m = ISO_RE.exec(s);
  if (!m || !isRealDate(Number(m[1]), Number(m[2]), Number(m[3]))) {
    throw new Error(`Некорректная дата: "${text}" (ожидается ГГГГ-ММ-ДД)`);
  }
  return s;
}

/** Дата отчёта: "10.11.2026" (день.месяц.год) или "2026-11-10". */
export function parseReportDate(text: string): IsoDate {
  const s = text.trim();
  const ru = RU_RE.exec(s);
  if (ru) {
    const [, d, m, y] = ru;
    return parseIsoDate(`${y}-${m}-${d}`);
  }
  if (ISO_RE.test(s)) return parseIsoDate(s);
  throw new Error(`Некорректная дата отчёта: "${text}" (ожидается ДД.ММ.ГГГГ или ГГГГ-ММ-ДД)`);
}

/** "2026-11-10" -> "10.11.2026" */
export function formatDate(date: IsoDate): string {
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}

/** Событие с датой `eventDate` уже произошло на дату отчёта (включительно). Пустая дата - не произошло. */
export function happenedBy(eventDate: IsoDate | null, reportDate: IsoDate): boolean {
  return eventDate !== null && eventDate <= reportDate;
}
