import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseCsvRecords } from '../src/csv.ts';

test('кавычки с запятой внутри, CRLF, пустые поля', () => {
  const text = 'a,b,c\r\nD-2,"Иван Петров, дизайнер",\r\nP-2,"Аванс, ошибочный платёж",50000.00\r\n';
  assert.deepEqual(parseCsv(text), [
    ['a', 'b', 'c'],
    ['D-2', 'Иван Петров, дизайнер', ''],
    ['P-2', 'Аванс, ошибочный платёж', '50000.00'],
  ]);
});

test('удвоенная кавычка, перевод строки в поле, LF, без перевода строки в конце, BOM', () => {
  const text = '﻿x,y\n"он сказал ""да""","две\nстроки"\n1,2';
  assert.deepEqual(parseCsv(text), [
    ['x', 'y'],
    ['он сказал "да"', 'две\nстроки'],
    ['1', '2'],
  ]);
});

test('незакрытая кавычка - ошибка', () => {
  assert.throws(() => parseCsv('a,"b\n'), /незакрытая кавычка/);
});

test('записи по заголовку и проверка колонок', () => {
  const recs = parseCsvRecords('id,name\r\n1,А\r\n', ['id', 'name'], 't.csv');
  assert.deepEqual(recs, [{ id: '1', name: 'А' }]);
  assert.throws(() => parseCsvRecords('id\r\n1\r\n', ['id', 'name'], 't.csv'), /нет колонки "name"/);
  assert.throws(() => parseCsvRecords('id,name\r\n1\r\n', ['id', 'name'], 't.csv'), /строка 2/);
});
