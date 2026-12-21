// Regras de cálculo. Valores sempre em centavos; datas em "AAAA-MM-DD" (hora local).
export const EXPENSE = ['Mercado', 'Restaurante', 'Transporte', 'Moradia', 'Contas', 'Assinaturas', 'Saúde', 'Lazer', 'Compras', 'Educação', 'Outros'];
export const INCOME = ['Salário', 'Extra', 'Outros'];
// Gastos fixos não entram na média diária: o aluguel não se repete todo dia.
export const FIXED = new Set(['Moradia', 'Contas', 'Assinaturas', 'Educação']);
const MIN_DAYS = 5;

export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const daysIn = ym => new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
export const shiftMonth = (ym, n) => iso(new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).slice(0, 7);
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const isVariable = t => t.type === 'expense' && !FIXED.has(t.cat);

// Média diária de gastos variáveis, contando só os dias desde o primeiro registro.
function dailyAvg(tx, ym, lastDay) {
  if (!tx.length) return null;
  const first = tx.reduce((m, t) => (t.date < m ? t.date : m), tx[0].date);
  if (first.slice(0, 7) > ym) return null;
  const from = first.slice(0, 7) === ym ? +first.slice(8) : 1;
  const days = lastDay - from + 1;
  if (days < MIN_DAYS) return null;
  return sum(tx.filter(t => isVariable(t) && t.date.startsWith(ym) && +t.date.slice(8) <= lastDay), t => t.amount) / days;
}

export function summary(state, ym, today) {
  const month = state.tx.filter(t => t.date.startsWith(ym));
  const income = sum(month.filter(t => t.type === 'income'), t => t.amount);
  const variable = sum(month.filter(isVariable), t => t.amount);
  const fixed = sum(month.filter(t => t.type === 'expense'), t => t.amount) - variable;
  // "initial" é o que já existia antes de criar a meta: não sai do mês.
  const saved = sum(state.goals.flatMap(g => g.moves).filter(m => !m.initial && m.date.startsWith(ym)), m => m.amount);
  const spent = fixed + variable;
  const out = { income, fixed, variable, spent, saved, left: income - spent - saved, current: ym === today.slice(0, 7), forecast: null, perDay: null, hasIncome: income > 0 };

  if (out.current) {
    const day = +today.slice(8), dim = daysIn(ym);
    const incomeE = Math.max(income, state.settings.income);
    const pool = incomeE - Math.max(fixed, state.settings.fixed) - variable - saved;
    out.hasIncome = incomeE > 0;
    if (out.hasIncome) {
      const prev = shiftMonth(ym, -1);
      const avg = dailyAvg(state.tx, ym, day) ?? dailyAvg(state.tx, prev, daysIn(prev));
      out.perDay = Math.floor(pool / (dim - day + 1));
      if (avg !== null) out.forecast = Math.round(pool - avg * (dim - day));
    }
  }
  const cats = {};
  for (const t of month) if (t.type === 'expense') cats[t.cat] = (cats[t.cat] || 0) + t.amount;
  out.cats = Object.entries(cats).sort((a, b) => b[1] - a[1]);
  return out;
}

export function goalStatus(g, today) {
  const ym = today.slice(0, 7);
  const saved = sum(g.moves, m => m.amount);
  const thisMonth = sum(g.moves.filter(m => !m.initial && m.date.startsWith(ym)), m => m.amount);
  const r = { saved, pct: Math.max(0, Math.min(100, Math.floor(saved / g.target * 100))), done: saved >= g.target, rest: Math.max(0, g.target - saved), late: false, need: null, needNow: null };
  if (g.deadline && !r.done) {
    if (g.deadline < today) r.late = true;
    else {
      const months = (+g.deadline.slice(0, 4) - +ym.slice(0, 4)) * 12 + +g.deadline.slice(5, 7) - +ym.slice(5, 7) + 1;
      r.need = Math.ceil((g.target - (saved - thisMonth)) / months);
      r.needNow = Math.max(0, r.need - thisMonth);
    }
  }
  return r;
}

export const emptyState = () => ({ v: 1, tx: [], goals: [], settings: { income: 0, fixed: 0 }, lastBackup: null });

// Confere um backup antes de substituir os dados. Lança erro se algo não bater.
export function parseState(raw) {
  const s = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const bad = () => { throw new Error('Arquivo de backup inválido'); };
  const int = n => Number.isSafeInteger(n) ? n : bad();
  const pos = n => int(n) > 0 ? n : bad();
  const nonneg = n => int(n) >= 0 ? n : bad();
  const str = x => typeof x === 'string' ? x : bad();
  const date = x => /^\d{4}-\d{2}-\d{2}$/.test(x) && iso(new Date(x + 'T12:00')) === x ? x : bad();
  if (!s || s.v !== 1 || !Array.isArray(s.tx) || !Array.isArray(s.goals) || !s.settings) bad();
  return {
    v: 1,
    tx: s.tx.map(t => ({ id: str(t.id), type: t.type === 'income' || t.type === 'expense' ? t.type : bad(), amount: pos(t.amount), cat: str(t.cat), note: str(t.note), date: date(t.date) })),
    goals: s.goals.map(g => ({ id: str(g.id), name: str(g.name), target: pos(g.target), deadline: g.deadline ? date(g.deadline) : null,
      moves: Array.isArray(g.moves) ? g.moves.map(m => ({ id: str(m.id), amount: int(m.amount), date: date(m.date), initial: m.initial === true })) : bad() })),
    settings: { income: nonneg(s.settings.income), fixed: nonneg(s.settings.fixed) },
    lastBackup: s.lastBackup ? date(s.lastBackup) : null,
  };
}
