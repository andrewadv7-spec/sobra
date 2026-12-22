// Regras de cálculo. Valores sempre em centavos; datas em "AAAA-MM-DD" (hora local).
export const EXPENSE = ['Mercado', 'Restaurante', 'Transporte', 'Moradia', 'Contas', 'Assinaturas', 'Saúde', 'Lazer', 'Compras', 'Educação', 'Outros'];
export const INCOME = ['Extra', 'Freelance', 'Venda', 'Presente', 'Outros'];
// Estas categorias não entram na média diária: o aluguel não se repete todo dia.
export const FIXED = new Set(['Moradia', 'Contas', 'Assinaturas', 'Educação']);
const MIN_DAYS = 5;

export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const daysIn = ym => new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
export const shiftMonth = (ym, n) => iso(new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).slice(0, 7);
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
/* Itens fixos (renda ou gasto) valem de "from" até "to", inclusive, em meses.
   Gasto "flex" é uma previsão para a categoria (ex.: mercado): os lançamentos
   dela abatem do previsto em vez de somar, e só o que passar conta a mais. */
export const activeIn = (list, ym) => list.filter(r => r.from <= ym && (!r.to || r.to >= ym));
export function envelopes(state, ym) {
  const env = {};
  for (const r of activeIn(state.recurring, ym)) if (r.kind === 'expense' && r.flex) env[r.cat] = (env[r.cat] || 0) + r.amount;
  return env;
}
export const loggedIn = (state, ym, cat) => sum(state.tx.filter(t => t.type === 'expense' && t.cat === cat && t.date.startsWith(ym)), t => t.amount);

// Parcelamento: item fixo com "parts" parcelas, a primeira no mês "from".
export const MAX_PARTS = 120;
export const planItem = (p) => ({ ...p, kind: 'expense', flex: false, to: shiftMonth(p.from, p.parts - 1) });
export const partNo = (r, ym) => (+ym.slice(0, 4) - +r.from.slice(0, 4)) * 12 + +ym.slice(5, 7) - +r.from.slice(5, 7) + 1;

// Mudar um item fixo vale deste mês em diante; os meses anteriores ficam como estavam.
export function editRecurring(list, id, patch, cur, newId) {
  return list.flatMap(r => r.id !== id ? [r] : r.from >= cur ? [{ ...r, ...patch }]
    : [{ ...r, to: shiftMonth(cur, -1) }, { ...r, ...patch, id: newId, from: cur }]);
}
export const removeRecurring = (list, id, cur) => list.flatMap(r => r.id !== id ? [r] : r.from >= cur ? [] : [{ ...r, to: shiftMonth(cur, -1) }]);

export function incomeOf(state, ym) {
  const fixed = sum(activeIn(state.recurring, ym).filter(r => r.kind === 'income'), r => r.amount);
  const extra = sum(state.tx.filter(t => t.type === 'income' && t.date.startsWith(ym)), t => t.amount);
  return { ym, fixed, extra, total: fixed + extra };
}

// Meta final de renda: o que já tinha + toda a renda desde o mês em que a meta foi criada.
export function incomeGoalStatus(state, today) {
  const g = state.incomeGoal, cur = today.slice(0, 7);
  const out = { total: 0, pct: 0, done: false, pace: 0, eta: null };
  if (!g.final) return out;
  const months = [];
  for (let m = g.from; m <= cur; m = shiftMonth(m, 1)) months.push(incomeOf(state, m).total);
  out.total = g.base + sum(months, x => x);
  out.done = out.total >= g.final;
  out.pct = Math.min(100, Math.floor(out.total / g.final * 100));
  const closed = months.length > 1 ? months.slice(0, -1) : months; // o mês atual ainda pode crescer
  out.pace = Math.round(sum(closed, x => x) / closed.length);
  if (!out.done && out.pace > 0) {
    const n = Math.ceil((g.final - out.total) / out.pace);
    if (n <= 600) out.eta = shiftMonth(cur, n);
  }
  return out;
}

// Média diária dos gastos do dia a dia, contando só os dias desde o primeiro registro.
function dailyAvg(state, ym, lastDay) {
  const tx = state.tx;
  if (!tx.length) return null;
  const first = tx.reduce((m, t) => (t.date < m ? t.date : m), tx[0].date);
  if (first.slice(0, 7) > ym) return null;
  const from = first.slice(0, 7) === ym ? +first.slice(8) : 1;
  const days = lastDay - from + 1;
  if (days < MIN_DAYS) return null;
  const env = envelopes(state, ym);
  return sum(tx.filter(t => t.type === 'expense' && !FIXED.has(t.cat) && !(t.cat in env) && t.date.startsWith(ym) && +t.date.slice(8) <= lastDay), t => t.amount) / days;
}

export function summary(state, ym, today) {
  const inc = incomeOf(state, ym), env = envelopes(state, ym), cats = {};
  const add = (c, v) => { cats[c] = (cats[c] || 0) + v; };
  let fixed = 0, variable = 0;
  for (const r of activeIn(state.recurring, ym)) if (r.kind === 'expense' && !r.flex) { fixed += r.amount; add(r.cat, r.amount); }
  for (const [c, planned] of Object.entries(env)) { const v = Math.max(planned, loggedIn(state, ym, c)); fixed += v; add(c, v); }
  for (const t of state.tx) if (t.type === 'expense' && t.date.startsWith(ym) && !(t.cat in env)) { variable += t.amount; add(t.cat, t.amount); }
  // "initial" é o que já existia antes de criar a meta: não sai do mês.
  const saved = sum(state.goals.flatMap(g => g.moves).filter(m => !m.initial && m.date.startsWith(ym)), m => m.amount);
  const left = inc.total - fixed - variable - saved;
  const out = { income: inc.total, incomeFixed: inc.fixed, extra: inc.extra, fixed, variable, saved, left, current: ym === today.slice(0, 7), forecast: null, perDay: null,
    cats: Object.entries(cats).sort((a, b) => b[1] - a[1]) };
  if (out.current && inc.total > 0) {
    const day = +today.slice(8), dim = daysIn(ym), prev = shiftMonth(ym, -1);
    out.perDay = Math.floor(left / (dim - day + 1));
    const avg = dailyAvg(state, ym, day) ?? dailyAvg(state, prev, daysIn(prev));
    if (avg !== null) out.forecast = Math.round(left - avg * (dim - day));
  }
  return out;
}

export function goalStatus(g, today) {
  const ym = today.slice(0, 7);
  const saved = sum(g.moves, m => m.amount);
  const thisMonth = sum(g.moves.filter(m => !m.initial && m.date.startsWith(ym)), m => m.amount);
  const r = { saved, pct: Math.max(0, Math.min(100, Math.floor(saved / g.target * 100))), done: saved >= g.target, rest: Math.max(0, g.target - saved), late: false, need: null, needNow: null, start: null, next: false };
  if (g.deadline && !r.done) {
    if (g.deadline < today) r.late = true;
    else {
      const months = (+g.deadline.slice(0, 4) - +ym.slice(0, 4)) * 12 + +g.deadline.slice(5, 7) - +ym.slice(5, 7) + 1;
      // "start": quanto era por mês antes de mexer na meta neste mês.
      r.start = Math.ceil((g.target - (saved - thisMonth)) / months);
      r.needNow = Math.max(0, r.start - thisMonth);
      // "need": o que falta agora dividido pelos meses que restam. Quem já guardou neste
      // mês cumpriu a vez dele, então a conta segue a partir do próximo.
      r.next = thisMonth > 0 && months > 1;
      r.need = Math.ceil(r.rest / (r.next ? months - 1 : months));
    }
  }
  return r;
}

export const emptyState = () => ({ v: 2, tx: [], recurring: [], goals: [], incomeGoal: { monthly: 0, final: 0, base: 0, from: null }, lastBackup: null });

// A versão 1 guardava só dois totais previstos. Viram itens fixos; se o mês atual já
// tem lançamentos equivalentes, começam no mês seguinte para não contar em dobro.
function migrate(s, cur) {
  const seen = f => s.tx.some(t => t.date?.startsWith?.(cur) && f(t));
  const item = (kind, name, amount, cat, dup) => ({ id: 'v1-' + kind, kind, name, amount, cat, flex: false, from: dup ? shiftMonth(cur, 1) : cur, to: null });
  const recurring = [];
  if (s.settings?.income > 0) recurring.push(item('income', 'Renda fixa', s.settings.income, 'Renda', seen(t => t.type === 'income')));
  if (s.settings?.fixed > 0) recurring.push(item('expense', 'Gastos fixos', s.settings.fixed, 'Contas', seen(t => t.type === 'expense' && FIXED.has(t.cat))));
  return { ...emptyState(), tx: s.tx, goals: s.goals, lastBackup: s.lastBackup, recurring };
}

// Confere os dados salvos ou de um backup antes de usar. Lança erro se algo não bater.
export function parseState(raw, cur = iso(new Date()).slice(0, 7)) {
  let s = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const bad = () => { throw new Error('Arquivo de backup inválido'); };
  const int = n => Number.isSafeInteger(n) ? n : bad();
  const pos = n => int(n) > 0 ? n : bad();
  const nonneg = n => int(n) >= 0 ? n : bad();
  const str = x => typeof x === 'string' ? x : bad();
  const kind = x => x === 'income' || x === 'expense' ? x : bad();
  const date = x => /^\d{4}-\d{2}-\d{2}$/.test(x) && iso(new Date(x + 'T12:00')) === x ? x : bad();
  const month = x => /^\d{4}-(0[1-9]|1[0-2])$/.test(x) ? x : bad();
  if (!s || !Array.isArray(s.tx) || !Array.isArray(s.goals)) bad();
  if (s.v === 1) s = migrate(s, cur);
  if (s.v !== 2 || !Array.isArray(s.recurring) || !s.incomeGoal) bad();
  const ig = s.incomeGoal;
  return {
    v: 2,
    tx: s.tx.map(t => ({ id: str(t.id), type: kind(t.type), amount: pos(t.amount), cat: str(t.cat), note: str(t.note), date: date(t.date) })),
    recurring: s.recurring.map(r => {
      const item = { id: str(r.id), kind: kind(r.kind), name: str(r.name), amount: pos(r.amount), cat: str(r.cat), flex: r.flex === true, from: month(r.from), to: r.to ? month(r.to) : null };
      if (r.parts === undefined) return item;
      return pos(r.parts) > MAX_PARTS || r.kind !== 'expense' ? bad() : planItem({ ...item, parts: r.parts });
    }),
    goals: s.goals.map(g => ({ id: str(g.id), name: str(g.name), target: pos(g.target), deadline: g.deadline ? date(g.deadline) : null,
      moves: Array.isArray(g.moves) ? g.moves.map(m => ({ id: str(m.id), amount: int(m.amount), date: date(m.date), initial: m.initial === true })) : bad() })),
    incomeGoal: { monthly: nonneg(ig.monthly), final: nonneg(ig.final), base: nonneg(ig.base), from: ig.final ? month(ig.from) : null },
    lastBackup: s.lastBackup ? date(s.lastBackup) : null,
  };
}
