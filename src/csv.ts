/**
 * Минимальный разбор CSV по RFC 4180: запятая-разделитель, поля в двойных кавычках
 * (внутри могут быть запятые, переводы строк и удвоенные кавычки), концы строк CRLF или LF.
 */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  const endField = () => {
    row.push(field);
    field = '';
    fieldStarted = false;
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === ',') {
      endField();
    } else if (ch === '\r' && src[i + 1] === '\n') {
      endRow();
      i++;
    } else if (ch === '\n' || ch === '\r') {
      endRow();
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (inQuotes) {
    throw new Error('CSV: незакрытая кавычка');
  }
  if (field !== '' || fieldStarted || row.length > 0) {
    endRow();
  }
  // пустые строки (например, в конце файла) не считаем записями
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

/** Разбор CSV с заголовком в массив объектов. Проверяет, что все нужные колонки есть. */
export function parseCsvRecords(text: string, requiredColumns: readonly string[], fileName: string): Record<string, string>[] {
  const rows = parseCsv(text);
  const header = rows[0];
  if (!header) throw new Error(`${fileName}: файл пуст`);
  const names = header.map((h) => h.trim());
  for (const col of requiredColumns) {
    if (!names.includes(col)) throw new Error(`${fileName}: нет колонки "${col}"`);
  }
  return rows.slice(1).map((r, idx) => {
    if (r.length !== names.length) {
      throw new Error(`${fileName}, строка ${idx + 2}: ${r.length} полей вместо ${names.length}`);
    }
    const rec: Record<string, string> = {};
    names.forEach((n, i) => {
      rec[n] = r[i]!.trim();
    });
    return rec;
  });
}
