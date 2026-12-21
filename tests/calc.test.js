import test from 'node:test';
import assert from 'node:assert/strict';
import { summary, goalStatus, emptyState, parseState, shiftMonth } from '../calc.js';
let n = 0;
const tx = (type, amount, cat, date) => ({ id: String(n++), type, amount, cat, note: '', date });

test('sobra desconta gastos e o que foi guardado, mas não o saldo inicial da meta', () => {
  const s = emptyState();
  s.tx = [tx('income', 500000, 'Salário', '2026-06-01'), tx('expense', 150000, 'Moradia', '2026-06-05'), tx('expense', 50000, 'Mercado', '2026-06-10')];
  s.goals = [{ id: 'g', name: 'x', target: 1e6, deadline: null, moves: [{ id: 'a', amount: 200000, date: '2026-06-01', initial: true }, { id: 'b', amount: 30000, date: '2026-06-02', initial: false }] }];
  const r = summary(s, '2026-06', '2026-06-10');
  assert.equal(r.left, 270000);
  assert.equal(r.forecast, 270000 - 5000 * 20); // aluguel fora da média
  assert.equal(r.perDay, Math.floor(270000 / 21));
});
test('usa renda e contas previstas enquanto não foram lançadas', () => {
  const s = emptyState(); s.settings = { income: 300000, fixed: 100000 };
  s.tx = [tx('expense', 10000, 'Lazer', '2026-06-01')];
  const r = summary(s, '2026-06', '2026-06-10');
  assert.equal(r.left, -10000);
  assert.equal(r.forecast, 190000 - 1000 * 20);
});
test('quem começa no meio do mês não dilui a média', () => {
  const s = emptyState(); s.settings.income = 100000;
  s.tx = [tx('expense', 10000, 'Lazer', '2026-06-21')];
  assert.equal(summary(s, '2026-06', '2026-06-22').forecast, null);
  assert.equal(summary(s, '2026-06', '2026-06-25').forecast, 90000 - 2000 * 5);
});
test('início do mês usa a média do mês anterior; mês passado não tem previsão', () => {
  const s = emptyState(); s.settings.income = 100000;
  s.tx = [tx('expense', 31000, 'Lazer', '2026-05-01')];
  assert.equal(summary(s, '2026-06', '2026-06-01').forecast, 100000 - 1000 * 29);
  assert.equal(summary(s, '2026-05', '2026-06-01').forecast, null);
});
test('metas: valor por mês, concluída e atrasada', () => {
  const g = { target: 120000, deadline: '2027-02-10', moves: [{ amount: 10000, date: '2026-12-02', initial: false }] };
  const r = goalStatus(g, '2026-12-21');
  assert.equal(r.need, 40000); assert.equal(r.needNow, 30000);
  assert.ok(goalStatus(g, '2027-02-11').late);
  assert.ok(goalStatus({ ...g, target: 10000 }, '2026-12-21').done);
});
test('virada de ano e validação de backup', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  const s = emptyState(); s.tx = [tx('income', 1, 'Extra', '2026-02-28')];
  assert.deepEqual(parseState(JSON.stringify(s)), s);
  s.tx[0].date = '2026-02-31'; assert.throws(() => parseState(s));
  assert.throws(() => parseState('{}'));
});
