import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadDataset, parseDataset, parseDisputed } from '../src/load.ts';

const DATA_DIR = fileURLToPath(new URL('../data', import.meta.url));

const C = 'contract_id,contractor,amount,signed_at\nD-1,X,100.00,2026-01-01\nD-2,Y,50.00,2026-01-01\n';
const W_HEAD = 'work_id,contract_id,title,price,status,completed_at,cancelled_at\n';
const P_HEAD = 'payment_id,contract_id,work_id,purpose,amount,status,created_at,paid_at,refunded_at\n';

test('реальные данные из data/ читаются без ошибок и предупреждений', () => {
  const { data, warnings } = loadDataset(DATA_DIR);
  assert.equal(data.contracts.length, 2);
  assert.equal(data.works.length, 9);
  assert.equal(data.payments.length, 8);
  assert.deepEqual(warnings, []);
  const d2 = data.contracts.find((c) => c.id === 'D-2')!;
  assert.equal(d2.contractor, 'Иван Петров, дизайнер');
  assert.equal(d2.amount, 9000000n);
  const p2 = data.payments.find((p) => p.id === 'P-2')!;
  assert.equal(p2.purpose, 'Аванс, ошибочный платёж');
  assert.equal(p2.refundedAt, '2026-09-10');
  const p4 = data.payments.find((p) => p.id === 'P-4')!;
  assert.equal(p4.paidAt, null);
  assert.equal(p4.workId, null);
});

test('ссылка на несуществующий договор или работу - ошибка', () => {
  assert.throws(
    () => parseDataset({ contracts: C, works: W_HEAD + 'W-1,D-9,t,100.00,planned,,\n', payments: P_HEAD }),
    /нет договора D-9/,
  );
  assert.throws(
    () => parseDataset({ contracts: C, works: W_HEAD, payments: P_HEAD + 'P-1,D-1,W-9,x,1.00,paid,2026-01-01,2026-01-01,\n' }),
    /нет работы W-9/,
  );
});

test('платёж привязан к работе чужого договора - ошибка', () => {
  assert.throws(
    () =>
      parseDataset({
        contracts: C,
        works: W_HEAD + 'W-1,D-2,t,50.00,planned,,\n',
        payments: P_HEAD + 'P-1,D-1,W-1,x,1.00,paid,2026-01-01,2026-01-01,\n',
      }),
    /относится к договору D-2/,
  );
});

test('повтор номера - ошибка', () => {
  assert.throws(
    () => parseDataset({ contracts: C + 'D-1,Z,1.00,2026-01-01\n', works: W_HEAD, payments: P_HEAD }),
    /D-1 встречается дважды/,
  );
});

test('расхождение статуса выгрузки с датами - только предупреждение', () => {
  const { warnings } = parseDataset({
    contracts: C,
    works: W_HEAD + 'W-1,D-1,t,100.00,planned,2026-02-01,\nW-2,D-2,t,50.00,done,2026-02-01,2026-03-01\n',
    payments: P_HEAD + 'P-1,D-1,,x,1.00,paid,2026-01-01,,\n',
  });
  assert.ok(warnings.some((w) => w.startsWith('W-1:') && w.includes('"done"')));
  assert.ok(warnings.some((w) => w.startsWith('W-2:') && w.includes('считаем отменённой')));
  assert.ok(warnings.some((w) => w.startsWith('P-1:') && w.includes('"queued"')));
});

test('сумма договора не равна сумме работ - предупреждение', () => {
  const { warnings } = parseDataset({ contracts: C, works: W_HEAD + 'W-1,D-1,t,90.00,planned,,\n', payments: P_HEAD });
  assert.ok(warnings.some((w) => w.startsWith('D-1:')));
});

test('список спорных платежей', () => {
  const m = parseDisputed('[{"payment_id":"P-3","reason":"материалы"}]');
  assert.equal(m.get('P-3'), 'материалы');
  assert.throws(() => parseDisputed('{"P-3":"x"}'), /массив/);
});
