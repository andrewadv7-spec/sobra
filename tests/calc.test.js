import test from 'node:test';
import assert from 'node:assert/strict';
import { summary, goalStatus, emptyState, parseState, shiftMonth, editRecurring, removeRecurring, incomeOf, incomeGoalStatus, planItem, partNo, cycleOf, cycleEnd, closing, bills, compare, paidKey, dueDate, goalHistory, upcoming, lastMonth, dueSoon, budgets } from '../calc.js';
const empty = () => ({ ...emptyState(), startDay: 1 }); // mês de calendário; o ciclo do dia 10 tem testes próprios
let n = 0;
const tx = (type, amount, cat, date) => ({ id: String(n++), type, amount, cat, note: '', date });
const rec = (kind, amount, cat, from, flex = false) => ({ id: String(n++), kind, name: cat, amount, cat, flex, from, to: null });
const base = () => { const s = empty(); s.recurring = [rec('income', 500000, 'Renda', '2026-05'), rec('expense', 150000, 'Moradia', '2026-06')]; return s; };

test('fixos entram sozinhos; extras, gastos e metas ajustam a sobra', () => {
  const s = base();
  s.tx = [tx('income', 20000, 'Extra', '2026-06-01'), tx('expense', 50000, 'Lazer', '2026-06-10')];
  s.goals = [{ moves: [{ amount: 200000, date: '2026-06-01', initial: true }, { amount: 30000, date: '2026-06-02', initial: false }] }];
  const r = summary(s, '2026-06', '2026-06-10');
  assert.equal(r.left, 290000);
  assert.equal(r.forecast, 290000 - 5000 * 20);
  assert.equal(r.perDay, Math.floor(290000 / 21));
  assert.equal(summary(s, '2026-05', '2026-06-10').left, 500000);
});
test('gasto previsto abate lançamentos e só soma o excedente', () => {
  const s = base(); s.recurring.push(rec('expense', 80000, 'Mercado', '2026-06', true));
  s.tx = [tx('expense', 30000, 'Mercado', '2026-06-01')];
  assert.equal(summary(s, '2026-06', '2026-06-10').left, 270000);
  assert.equal(summary(s, '2026-06', '2026-06-10').forecast, 270000);
  s.tx.push(tx('expense', 60000, 'Mercado', '2026-06-08'));
  const r = summary(s, '2026-06', '2026-06-10');
  assert.equal(r.left, 260000); assert.equal(r.variable, 0);
  assert.equal(r.cats.reduce((a, c) => a + c[1], 0), r.fixed + r.variable);
});
test('editar ou remover fixo não altera meses anteriores', () => {
  const s = base(), id = s.recurring[0].id;
  s.recurring = editRecurring(s.recurring, id, { amount: 600000 }, '2026-07', 'novo');
  assert.equal(incomeOf(s, '2026-06').fixed, 500000); assert.equal(incomeOf(s, '2026-07').fixed, 600000);
  s.recurring = editRecurring(s.recurring, 'novo', { amount: 700000 }, '2026-07', 'x');
  assert.equal(incomeOf(s, '2026-07').fixed, 700000);
  s.recurring = removeRecurring(s.recurring, 'novo', '2026-07');
  assert.equal(incomeOf(s, '2026-07').fixed, 0); assert.equal(incomeOf(s, '2026-06').fixed, 500000);
});
test('meta final soma a renda e estima a chegada pela média dos meses fechados', () => {
  const s = base(); s.incomeGoal = { monthly: 0, final: 3000000, base: 100000, from: '2026-05' };
  s.tx = [tx('income', 100000, 'Extra', '2026-06-03')];
  const r = incomeGoalStatus(s, '2026-07-10');
  assert.equal(r.total, 1700000); assert.equal(r.pace, 550000); assert.equal(r.eta, '2026-10');
  s.incomeGoal.final = 1700000; assert.ok(incomeGoalStatus(s, '2026-07-10').done);
});
test('previsão: começo no meio do mês e média do mês anterior', () => {
  const s = empty(); s.recurring = [rec('income', 100000, 'Renda', '2026-05')];
  s.tx = [tx('expense', 10000, 'Lazer', '2026-06-21')];
  assert.equal(summary(s, '2026-06', '2026-06-22').forecast, null);
  assert.equal(summary(s, '2026-06', '2026-06-25').forecast, 90000 - 2000 * 5);
  s.tx = [tx('expense', 31000, 'Lazer', '2026-05-01')];
  assert.equal(summary(s, '2026-06', '2026-06-01').forecast, 100000 - 1000 * 29);
});
test('metas de economia: valor por mês, concluída e atrasada', () => {
  const g = { target: 120000, deadline: '2027-02-10', moves: [{ amount: 10000, date: '2026-12-02', initial: false }] };
  const r = goalStatus(g, '2026-12-21', 1);
  assert.equal(r.start, 40000); assert.equal(r.needNow, 30000);
  assert.ok(goalStatus(g, '2027-02-11', 1).late);
  assert.ok(goalStatus({ ...g, target: 10000 }, '2026-12-21', 1).done);
});
test('dados da versão 1 migram sem contar em dobro', () => {
  const v1 = { v: 1, tx: [tx('income', 1000, 'Salário', '2026-06-05')], goals: [], settings: { income: 1000, fixed: 300 }, lastBackup: null };
  const s = parseState(v1, '2026-06');
  assert.equal(incomeOf(s, '2026-06').total, 1000); assert.equal(incomeOf(s, '2026-07').total, 1000);
  assert.equal(summary(s, '2026-06', '2026-06-10').left, 700);
  assert.equal(s.tx.length, 1);
});
test('virada de ano e validação de backup', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  const s = base(); s.tx = [tx('income', 1, 'Extra', '2026-02-28')];
  assert.deepEqual(parseState(JSON.stringify(s)), s);
  s.tx[0].date = '2026-02-31'; assert.throws(() => parseState(s));
  assert.throws(() => parseState('{}'));
});
test('parcelas: contam do primeiro ao último mês, numeradas', () => {
  const s = empty(); s.recurring = [planItem({ id: 'p', name: 'Bicicleta', amount: 10000, cat: 'Compras', from: '2026-12', parts: 10 })];
  assert.equal(s.recurring[0].to, '2027-09');
  const fixed = m => summary(s, m, '2026-12-10').fixed;
  assert.deepEqual(['2026-11', '2026-12', '2027-09', '2027-10'].map(fixed), [0, 10000, 10000, 0]);
  assert.equal(partNo(s.recurring[0], '2026-12'), 1); assert.equal(partNo(s.recurring[0], '2027-09'), 10);
  assert.deepEqual(parseState(JSON.stringify(s)), s);
  s.recurring[0].parts = 0; assert.throws(() => parseState(s));
});
test('valor por mês da meta acompanha o que foi guardado', () => {
  const goal = (...moves) => ({ target: 2000000, deadline: '2027-08-10', moves: moves.map(([amount, date]) => ({ amount, date, initial: false })) });
  const need = (g, d = '2026-12-21') => goalStatus(g, d, 1).need;
  const base = need(goal());
  assert.equal(base, 222223);
  assert.equal(need(goal([975000, '2026-12-20'])), 128125);                    // guardou mais: cai
  assert.ok(need(goal([50000, '2026-12-20'])) > base);                         // guardou menos: sobe
  assert.ok(Math.abs(need(goal([222223, '2026-12-20'])) - base) <= 1);         // guardou o pedido: igual
  assert.equal(need(goal([50000, '2026-12-20'])), need(goal([50000, '2026-12-20']), '2027-01-01')); // não pula na virada
  assert.ok(need(goal(), '2027-01-01') > base);                                // não guardou nada: sobe
  assert.equal(need({ ...goal([50000, '2027-08-01']) }, '2027-08-02'), 1950000); // último mês
});
test('mês que começa no dia 10', () => {
  assert.deepEqual(['2026-12-09', '2026-12-10', '2027-01-09', '2027-01-10'].map(d => cycleOf(d, 10)), ['2026-11', '2026-12', '2026-12', '2027-01']);
  assert.equal(cycleEnd('2026-12', 10), '2027-01-09'); assert.equal(cycleEnd('2026-12', 1), '2026-12-31');
  const s = emptyState(); s.recurring = [rec('income', 310000, 'Renda', '2026-12')];
  s.tx = [tx('expense', 10000, 'Lazer', '2026-12-09'), tx('expense', 31000, 'Lazer', '2026-12-10'), tx('expense', 9000, 'Lazer', '2027-01-03')];
  const r = summary(s, '2026-12', '2027-01-09');
  assert.equal(r.current, true); assert.equal(r.variable, 40000); assert.equal(r.perDay, 270000); assert.equal(r.forecast, 270000);
  assert.equal(summary(s, '2026-12', '2026-12-10').perDay, Math.floor(270000 / 31));
  assert.equal(summary(s, '2026-11', '2027-01-09').variable, 10000);
  assert.equal(summary(s, '2027-01', '2027-01-10').left, 310000);
  const g = d => goalStatus({ target: 90000, deadline: d, moves: [] }, '2026-12-22', 10).need;
  assert.equal(g('2027-08-10'), 10000); assert.equal(g('2027-08-09'), 11250);
  const { startDay, ...old } = s; assert.equal(parseState(old).startDay, 10);
  assert.throws(() => parseState({ ...s, startDay: 31 }));
});
test('fechamento aparece uma vez, com a sobra do mês anterior', () => {
  const s = { ...emptyState(), closed: '2026-11' }; s.recurring = [rec('income', 100000, 'Renda', '2026-12')];
  s.tx = [tx('expense', 30000, 'Lazer', '2027-01-09')];
  assert.equal(closing(s, '2027-01-09'), null);
  assert.deepEqual(closing(s, '2027-01-10'), { ym: '2026-12', left: 70000, unused: 0 });
  s.goals = [{ moves: [{ amount: 70000, date: '2027-01-09', initial: false }] }];
  assert.equal(closing(s, '2027-01-10'), null);
  assert.equal(summary(s, '2027-01', '2027-01-10').left, 100000);
  s.goals = []; s.closed = '2026-12'; assert.equal(closing(s, '2027-01-10'), null);
});
test('contas: previsão fica fora e pagas saem do total em aberto', () => {
  const s = base(); s.recurring.push(rec('expense', 9000, 'Contas', '2026-06'), rec('expense', 80000, 'Mercado', '2026-06', true));
  s.paid = [paidKey('2026-06', s.recurring[1].id)];
  const b = bills(s, '2026-06');
  assert.equal(b.items.length, 2); assert.equal(b.open, 9000); assert.equal(b.items[1].paid, true);
  assert.equal(bills(s, '2026-07').open, 159000);
});
test('comparação vai até o mesmo dia do ciclo e exige mês inteiro', () => {
  const s = emptyState();
  s.tx = [tx('expense', 1000, 'Lazer', '2026-12-12'), tx('expense', 5000, 'Mercado', '2026-12-20'), tx('expense', 4000, 'Lazer', '2027-01-15')];
  assert.deepEqual(compare(s, '2026-12', '2026-12-22'), { since: '2027-01-10' });
  assert.deepEqual(compare(s, '2027-01', '2027-01-15').rows, [{ cat: 'Lazer', now: 4000, before: 1000, diff: 3000 }]);
  assert.equal(compare(s, '2027-01', '2027-01-20').diff, -2000);
  assert.equal(compare(s, '2027-01', '2027-02-20').diff, -2000);
  s.tx[0].date = '2026-12-19'; assert.equal(compare(s, '2027-01', '2027-01-15').since, '2027-02-10');
});
test('vencimento segue o calendário e ordena as contas', () => {
  assert.equal(dueDate(2, '2026-12'), '2026-12-02'); assert.equal(dueDate(31, '2027-02'), '2027-02-28');
  const s = emptyState();
  s.recurring = [rec('expense', 100, 'Contas', '2026-12'), { ...rec('expense', 1, 'Contas', '2026-12'), due: 20 }, { ...rec('expense', 7, 'Contas', '2026-12'), due: 2 }];
  assert.deepEqual(bills(s, '2026-12').items.map(i => i.due), ['2026-12-02', '2026-12-20', null]);
  assert.deepEqual(dueSoon(s, '2026-12').map(i => i.due), ['2027-01-02']); // vence antes de receber em 10/01
  assert.deepEqual(dueSoon({ ...s, startDay: 1 }, '2026-12'), []);
  assert.deepEqual(parseState(JSON.stringify(s)).recurring, s.recurring);
  s.recurring[1].due = 32; assert.throws(() => parseState(s));
});
test('parcelas antigas passam para o mês do calendário uma única vez', () => {
  const { dueByCalendar, ...old } = emptyState();
  const plan = (id, due) => planItem({ id, name: id, amount: 1, cat: 'Outros', from: '2026-11', parts: 3, due });
  old.recurring = [plan('a', 5), plan('b', 15)]; old.paid = ['2026-11:a', '2026-11:b'];
  const s = parseState(old);
  assert.deepEqual(s.recurring.map(r => [r.from, r.to]), [['2026-12', '2027-02'], ['2026-11', '2027-01']]);
  assert.deepEqual(s.paid, ['2026-12:a', '2026-11:b']);
  assert.deepEqual(parseState(JSON.stringify(s)), s);
});
test('sobra levada muda de mês sem virar renda', () => {
  const s = base(); s.carry = [{ id: 'c', from: '2026-05', to: '2026-06', amount: 200000 }];
  assert.equal(summary(s, '2026-05', '2026-06-10').left, 300000);
  assert.equal(summary(s, '2026-06', '2026-06-10').left, 550000);
  assert.equal(incomeOf(s, '2026-06').total, 500000);
  assert.deepEqual(parseState(JSON.stringify(s)), s);
  s.carry[0].to = '2026-05'; assert.throws(() => parseState(s));
});
test('andamento da meta: meses, ritmo e chegada', () => {
  const mv = (amount, date, initial = false) => ({ amount, date, initial });
  const g = { target: 1500000, moves: [mv(150000, '2026-12-20'), mv(100000, '2026-12-09'), mv(50000, '2026-10-15', true)] };
  const h = goalHistory(g, '2026-12-23', 10);
  assert.deepEqual(h.rows.map(r => [r.ym, r.amount, r.total]), [['2026-10', 0, 50000], ['2026-11', 100000, 150000], ['2026-12', 150000, 300000]]);
  assert.equal(h.pace, 125000); assert.equal(h.eta, '2027-10');
  assert.equal(goalHistory(g, '2027-01-12', 10).pace, 125000);              // mês novo ainda sem movimento
  assert.equal(goalHistory(g, '2027-02-12', 10).pace, Math.round(250000 / 3)); // mês fechado sem guardar conta
  assert.deepEqual(goalHistory({ target: 1, moves: [] }, '2026-12-23', 10).rows, []);
});
test('próximos meses somam fixos e parcelas ainda ativas', () => {
  const s = base();
  s.recurring.push(planItem({ id: 'p', name: 'Óculos', amount: 5000, cat: 'Saúde', from: '2026-05', parts: 4 }));
  const u = upcoming(s, '2026-06', 3);
  assert.deepEqual(u.map(x => [x.ym, x.total, x.parts, x.ending.length]), [['2026-07', 155000, 5000, 0], ['2026-08', 155000, 5000, 1], ['2026-09', 150000, 0, 0]]);
  assert.equal(u[2].left, 350000);
  assert.equal(lastMonth(s, '2026-06'), '2027-06');
  s.recurring.push(planItem({ id: 'q', name: 'x', amount: 1, cat: 'Outros', from: '2026-06', parts: 24 }));
  assert.equal(lastMonth(s, '2026-06'), '2028-05');
});
test('previsto: direcionar libera o valor e o mês fechado conta só o usado', () => {
  const s = base(); s.recurring.push(rec('expense', 50000, 'Mercado', '2026-06', true), rec('expense', 20000, 'Lazer', '2026-06', true));
  s.tx = [tx('expense', 40000, 'Mercado', '2026-06-05'), tx('expense', 25000, 'Lazer', '2026-06-06')];
  const left = (m, d) => summary(s, m, d).left;
  assert.equal(left('2026-06', '2026-06-20'), 500000 - 150000 - 50000 - 25000);
  assert.deepEqual(budgets(s, '2026-06').map(b => b.rest), [10000, -5000]);
  const closed = summary(s, '2026-06', '2026-07-01');
  assert.equal(closed.left, 500000 - 150000 - 65000); assert.equal(closed.unused, 10000);
  s.adjust = [{ id: 'a', ym: '2026-06', from: 'Mercado', amount: 10000, to: null, goal: null, move: null }];
  assert.equal(left('2026-06', '2026-06-20'), 500000 - 150000 - 40000 - 25000);
  s.adjust[0].to = 'Lazer';
  assert.deepEqual(budgets(s, '2026-06').map(b => [b.cat, b.planned, b.rest]), [['Mercado', 40000, 0], ['Lazer', 30000, 5000]]);
  assert.equal(budgets(s, '2026-07')[0].planned, 50000);
  assert.deepEqual(parseState(JSON.stringify(s)), s);
});
