// Regras de cálculo. Valores sempre em centavos; datas em "AAAA-MM-DD" (hora local).
export const EXPENSE = ['Mercado', 'Restaurante', 'Transporte', 'Moradia', 'Contas', 'Assinaturas', 'Saúde', 'Lazer', 'Compras', 'Educação', 'Outros'];
export const INCOME = ['Extra', 'Freelance', 'Venda', 'Presente', 'Outros'];
// Estas categorias não entram na média diária: o aluguel não se repete todo dia.
export const FIXED = new Set(['Moradia', 'Contas', 'Assinaturas', 'Educação']);
const MIN_DAYS = 5;

export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const shiftMonth = (ym, n) => iso(new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).slice(0, 7);

/* O "mês" do app vai de um dia de recebimento até a véspera do próximo e leva o nome
   do mês em que começa: com o dia 10, dezembro vai de 10/12 a 09/01. */
export const cycleOf = (date, start) => +date.slice(8) >= start ? date.slice(0, 7) : shiftMonth(date.slice(0, 7), -1);
export const cycleStart = (ym, start) => `${ym}-${String(start).padStart(2, '0')}`;
export const addDays = (date, n) => iso(new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8) + n));
export const cycleEnd = (ym, start) => addDays(cycleStart(shiftMonth(ym, 1), start), -1);
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1; // inclusive
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
/* Itens fixos (renda ou gasto) valem de "from" até "to", inclusive, em meses.
   Gasto "flex" é uma previsão para a categoria (ex.: mercado): os lançamentos
   dela abatem do previsto em vez de somar, e só o que passar conta a mais. */
export const activeIn = (list, ym) => list.filter(r => r.from <= ym && (!r.to || r.to >= ym));
export function envelopes(state, ym) {
  const env = {};
  for (const r of activeIn(state.recurring, ym)) if (r.kind === 'expense' && r.flex) env[r.cat] = (env[r.cat] || 0) + r.amount;
  // Valores direcionados: saem do previsto de uma categoria e podem reforçar o de outra.
  for (const a of state.adjust) if (a.ym === ym) {
    if (a.from in env) env[a.from] = Math.max(0, env[a.from] - a.amount);
    if (a.to in env) env[a.to] += a.amount;
  }
  return env;
}
export const loggedIn = (state, ym, cat) => sum(state.tx.filter(t => t.type === 'expense' && t.cat === cat && cycleOf(t.date, state.startDay) === ym), t => t.amount);

// Parcelamento: item fixo com "parts" parcelas, a primeira no mês "from".
export const MAX_PARTS = 120;
export const planItem = (p) => ({ ...p, kind: 'expense', flex: false, to: shiftMonth(p.from, p.parts - 1) });
export const partNo = (r, ym) => (+ym.slice(0, 4) - +r.from.slice(0, 4)) * 12 + +ym.slice(5, 7) - +r.from.slice(5, 7) + 1;

// Previsto x usado por categoria.
export function budgets(state, ym) {
  const items = activeIn(state.recurring, ym).filter(r => r.kind === 'expense' && r.flex);
  return Object.entries(envelopes(state, ym)).map(([cat, planned]) => {
    const used = loggedIn(state, ym, cat);
    return { cat, name: [...new Set(items.filter(r => r.cat === cat).map(r => r.name))].join(', '), planned, used, rest: planned - used, moved: state.adjust.filter(a => a.ym === ym && a.from === cat) };
  }).sort((a, b) => b.planned - a.planned);
}

// Mudar um item fixo vale deste mês em diante; os meses anteriores ficam como estavam.
export function editRecurring(list, id, patch, cur, newId) {
  return list.flatMap(r => r.id !== id ? [r] : r.from >= cur ? [{ ...r, ...patch }]
    : [{ ...r, to: shiftMonth(cur, -1) }, { ...r, ...patch, id: newId, from: cur }]);
}
export const removeRecurring = (list, id, cur) => list.flatMap(r => r.id !== id ? [r] : r.from >= cur ? [] : [{ ...r, to: shiftMonth(cur, -1) }]);

export function incomeOf(state, ym) {
  const fixed = sum(activeIn(state.recurring, ym).filter(r => r.kind === 'income'), r => r.amount);
  const extra = sum(state.tx.filter(t => t.type === 'income' && cycleOf(t.date, state.startDay) === ym), t => t.amount);
  return { ym, fixed, extra, total: fixed + extra };
}

// Meta final de renda: o que já tinha + toda a renda desde o mês em que a meta foi criada.
export function incomeGoalStatus(state, today) {
  const g = state.incomeGoal, cur = cycleOf(today, state.startDay);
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
function dailyAvg(state, ym, until) {
  const { tx, startDay } = state;
  if (!tx.length) return null;
  const first = tx.reduce((m, t) => (t.date < m ? t.date : m), tx[0].date), begin = cycleStart(ym, startDay);
  const from = first > begin ? first : begin, days = daysBetween(from, until);
  if (days < MIN_DAYS) return null;
  const env = envelopes(state, ym);
  return sum(tx.filter(t => t.type === 'expense' && !FIXED.has(t.cat) && !(t.cat in env) && t.date >= from && t.date <= until), t => t.amount) / days;
}

export function summary(state, ym, today) {
  const start = state.startDay, inc = incomeOf(state, ym), env = envelopes(state, ym), cats = {};
  const add = (c, v) => { cats[c] = (cats[c] || 0) + v; };
  let fixed = 0, variable = 0;
  for (const r of activeIn(state.recurring, ym)) if (r.kind === 'expense' && !r.flex) { fixed += r.amount; add(r.cat, r.amount); }
  // Previsto fica reservado enquanto o mês corre; depois que ele fecha, vale só o que foi usado.
  const past = ym < cycleOf(today, start);
  let unused = 0;
  for (const [c, planned] of Object.entries(env)) {
    const used = loggedIn(state, ym, c), v = past ? used : Math.max(planned, used);
    if (past) unused += Math.max(0, planned - used);
    fixed += v; if (v) add(c, v);
  }
  for (const t of state.tx) if (t.type === 'expense' && cycleOf(t.date, start) === ym && !(t.cat in env)) { variable += t.amount; add(t.cat, t.amount); }
  // "initial" é o que já existia antes de criar a meta: não sai do mês.
  const saved = sum(state.goals.flatMap(g => g.moves).filter(m => !m.initial && cycleOf(m.date, start) === ym), m => m.amount);
  // Sobra levada de um mês para outro: não é renda, só muda de mês.
  const carriedIn = sum(state.carry.filter(c => c.to === ym), c => c.amount), carriedOut = sum(state.carry.filter(c => c.from === ym), c => c.amount);
  const left = inc.total + carriedIn - carriedOut - fixed - variable - saved;
  const out = { income: inc.total, incomeFixed: inc.fixed, extra: inc.extra, fixed, variable, saved, carriedIn, carriedOut, left, unused, current: ym === cycleOf(today, start), forecast: null, perDay: null,
    cats: Object.entries(cats).sort((a, b) => b[1] - a[1]) };
  if (out.current && inc.total + carriedIn > 0) {
    const daysLeft = daysBetween(today, cycleEnd(ym, start)), prev = shiftMonth(ym, -1); // contando hoje
    out.perDay = Math.floor(left / daysLeft);
    const avg = dailyAvg(state, ym, today) ?? dailyAvg(state, prev, cycleEnd(prev, start));
    if (avg !== null) out.forecast = Math.round(left - avg * (daysLeft - 1));
  }
  return out;
}

// O vencimento segue o calendário, não o ciclo: dia 2 de dezembro é conta de dezembro,
// mesmo que o mês do app comece no dia 10. Dia 31 vira o último dia em meses curtos.
export function dueDate(day, ym) {
  const last = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
  return `${ym}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

// Contas com valor certo (fixos e parcelas) do mês: não pagas primeiro, por vencimento.
export const paidKey = (ym, id) => `${ym}:${id}`;
export function bills(state, ym) {
  const items = activeIn(state.recurring, ym).filter(r => r.kind === 'expense' && !r.flex)
    .map(r => ({ r, paid: state.paid.includes(paidKey(ym, r.id)), due: r.due ? dueDate(r.due, ym) : null }))
    .sort((a, b) => a.paid - b.paid || (a.due || '9999').localeCompare(b.due || '9999') || b.r.amount - a.r.amount);
  return { items, open: sum(items.filter(i => !i.paid), i => i.r.amount), total: sum(items, i => i.r.amount) };
}
// Contas do mês seguinte que vencem antes de o ciclo atual acabar (antes do próximo pagamento).
export function dueSoon(state, ym) {
  const end = cycleEnd(ym, state.startDay);
  return bills(state, shiftMonth(ym, 1)).items.filter(i => i.due && i.due <= end);
}

// Contas já conhecidas dos próximos meses: fixos (com previsões) e parcelas.
export function upcoming(state, cur, n) {
  return Array.from({ length: n }, (_, i) => {
    const ym = shiftMonth(cur, i + 1), r = summary(state, ym, cycleStart(cur, state.startDay));
    const plans = activeIn(state.recurring, ym).filter(x => x.parts);
    return { ym, total: r.fixed, parts: sum(plans, x => x.amount), ending: plans.filter(x => x.to === ym).map(x => x.name), left: r.left };
  });
}
// Até onde dá para avançar: um ano, ou até a última parcela se for mais longe.
export const lastMonth = (state, cur) => state.recurring.reduce((m, r) => (r.parts && r.to > m ? r.to : m), shiftMonth(cur, 12));

// Fechamento: o mês anterior, se teve renda e ainda não foi tratado.
export function closing(state, today) {
  const prev = shiftMonth(cycleOf(today, state.startDay), -1);
  if (!state.closed || state.closed >= prev) return null;
  const r = summary(state, prev, today);
  return r.income > 0 && r.left !== 0 ? { ym: prev, left: r.left, unused: r.unused } : null;
}

// Compara os gastos lançados com os do mês anterior. No mês atual, só até o mesmo dia do ciclo.
// Exige um mês anterior registrado desde o começo (até 4 dias de folga); antes disso devolve "since".
export function compare(state, ym, today) {
  const { tx, startDay } = state;
  if (!tx.length) return null;
  const first = tx.reduce((m, t) => (t.date < m ? t.date : m), tx[0].date);
  const c = cycleOf(first, startDay), full = first <= addDays(cycleStart(c, startDay), 4) ? c : shiftMonth(c, 1);
  if (ym <= full) return { since: cycleStart(shiftMonth(full, 1), startDay) };
  const prev = shiftMonth(ym, -1), current = ym === cycleOf(today, startDay);
  let until = cycleEnd(prev, startDay);
  if (current) {
    const same = addDays(cycleStart(prev, startDay), daysBetween(cycleStart(ym, startDay), today) - 1);
    if (same < until) until = same;
  }
  const cats = {};
  for (const t of tx) {
    if (t.type !== 'expense') continue;
    const m = cycleOf(t.date, startDay), v = cats[t.cat] || { now: 0, before: 0 };
    if (m === ym && (!current || t.date <= today)) v.now += t.amount;
    else if (m === prev && t.date <= until) v.before += t.amount;
    else continue;
    cats[t.cat] = v;
  }
  const rows = Object.entries(cats).map(([cat, v]) => ({ cat, ...v, diff: v.now - v.before })).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  return { prev, current, rows, diff: sum(rows, r => r.diff) };
}

export function goalStatus(g, today, start) {
  const ym = cycleOf(today, start);
  const saved = sum(g.moves, m => m.amount);
  const thisMonth = sum(g.moves.filter(m => !m.initial && cycleOf(m.date, start) === ym), m => m.amount);
  const r = { saved, pct: Math.max(0, Math.min(100, Math.floor(saved / g.target * 100))), done: saved >= g.target, rest: Math.max(0, g.target - saved), late: false, need: null, needNow: null, start: null, next: false };
  if (g.deadline && !r.done) {
    if (g.deadline < today) r.late = true;
    else {
      const months = partNo({ from: ym }, cycleOf(g.deadline, start));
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

// Andamento da meta: um registro por mês, do primeiro movimento até o mês atual.
export function goalHistory(g, today, start) {
  const cur = cycleOf(today, start), out = { rows: [], pace: 0, eta: null };
  if (!g.moves.length) return out;
  const months = g.moves.map(m => cycleOf(m.date, start));
  let total = 0;
  for (let ym = months.reduce((a, b) => (b < a ? b : a), cur); ym <= cur; ym = shiftMonth(ym, 1)) {
    const own = g.moves.filter((_, i) => months[i] === ym);
    const initial = sum(own.filter(m => m.initial), m => m.amount), amount = sum(own.filter(m => !m.initial), m => m.amount);
    total += initial + amount;
    out.rows.push({ ym, initial, amount, total });
  }
  // Ritmo: média guardada por mês desde o primeiro valor guardado. O mês atual só entra
  // se já teve movimento, para não derrubar a média antes de ele acabar.
  const from = out.rows.findIndex(r => r.amount !== 0);
  if (from >= 0) {
    let used = out.rows.slice(from);
    if (used.length > 1 && used.at(-1).amount === 0) used = used.slice(0, -1);
    out.pace = Math.round(sum(used, r => r.amount) / used.length);
  }
  if (total < g.target && out.pace > 0) {
    const n = Math.ceil((g.target - total) / out.pace);
    if (n <= 600) out.eta = shiftMonth(cur, n);
  }
  return out;
}

export const DEFAULT_START = 10;
export const emptyState = () => ({ v: 2, startDay: DEFAULT_START, tx: [], recurring: [], goals: [], paid: [], dueByCalendar: true, carry: [], adjust: [], closed: null, incomeGoal: { monthly: 0, final: 0, base: 0, from: null }, lastBackup: null });

// A versão 1 guardava só dois totais previstos. Viram itens fixos; se o mês atual já
// tem lançamentos equivalentes, começam no mês seguinte para não contar em dobro.
function migrate(s, cur) {
  const seen = f => s.tx.some(t => typeof t.date === 'string' && cycleOf(t.date, DEFAULT_START) === cur && f(t));
  const item = (kind, name, amount, cat, dup) => ({ id: 'v1-' + kind, kind, name, amount, cat, flex: false, from: dup ? shiftMonth(cur, 1) : cur, to: null });
  const recurring = [];
  if (s.settings?.income > 0) recurring.push(item('income', 'Renda fixa', s.settings.income, 'Renda', seen(t => t.type === 'income')));
  if (s.settings?.fixed > 0) recurring.push(item('expense', 'Gastos fixos', s.settings.fixed, 'Contas', seen(t => t.type === 'expense' && FIXED.has(t.cat))));
  return { ...emptyState(), tx: s.tx, goals: s.goals, lastBackup: s.lastBackup, recurring };
}

// Confere os dados salvos ou de um backup antes de usar. Lança erro se algo não bater.
export function parseState(raw, cur = cycleOf(iso(new Date()), DEFAULT_START)) {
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
  const startDay = s.startDay ?? DEFAULT_START;
  // Antes, parcela com vencimento anterior ao dia do pagamento ficava no mês do ciclo.
  // Passa para o mês do calendário, mantendo as datas reais e as marcas de pago.
  if (!s.dueByCalendar) {
    const moved = new Set(s.recurring.filter(r => r.parts && r.due && r.due < startDay).map(r => r.id));
    s = { ...s, recurring: s.recurring.map(r => moved.has(r.id) ? { ...r, from: shiftMonth(month(r.from), 1) } : r),
      paid: s.paid?.map(k => moved.has(str(k).slice(8)) ? paidKey(shiftMonth(k.slice(0, 7), 1), k.slice(8)) : k) };
  }
  if (!Number.isInteger(startDay) || startDay < 1 || startDay > 28) bad();
  return {
    v: 2, startDay, dueByCalendar: true,
    tx: s.tx.map(t => ({ id: str(t.id), type: kind(t.type), amount: pos(t.amount), cat: str(t.cat), note: str(t.note), date: date(t.date) })),
    recurring: s.recurring.map(r => {
      const item = { id: str(r.id), kind: kind(r.kind), name: str(r.name), amount: pos(r.amount), cat: str(r.cat), flex: r.flex === true, from: month(r.from), to: r.to ? month(r.to) : null };
      if (r.due) { if (!Number.isInteger(r.due) || r.due < 1 || r.due > 31) bad(); item.due = r.due; }
      if (r.parts === undefined) return item;
      return pos(r.parts) > MAX_PARTS || r.kind !== 'expense' ? bad() : planItem({ ...item, parts: r.parts });
    }),
    goals: s.goals.map(g => ({ id: str(g.id), name: str(g.name), target: pos(g.target), deadline: g.deadline ? date(g.deadline) : null,
      moves: Array.isArray(g.moves) ? g.moves.map(m => ({ id: str(m.id), amount: int(m.amount), date: date(m.date), initial: m.initial === true })) : bad() })),
    incomeGoal: { monthly: nonneg(ig.monthly), final: nonneg(ig.final), base: nonneg(ig.base), from: ig.final ? month(ig.from) : null },
    paid: s.paid === undefined ? [] : Array.isArray(s.paid) ? s.paid.map(str) : bad(),
    carry: s.carry === undefined ? [] : Array.isArray(s.carry) ? s.carry.map(c => month(c.from) < month(c.to) ? { id: str(c.id), from: c.from, to: c.to, amount: pos(c.amount) } : bad()) : bad(),
    adjust: s.adjust === undefined ? [] : Array.isArray(s.adjust) ? s.adjust.map(a => ({ id: str(a.id), ym: month(a.ym), from: str(a.from), amount: pos(a.amount), to: a.to ? str(a.to) : null, goal: a.goal ? str(a.goal) : null, move: a.move ? str(a.move) : null })) : bad(),
    closed: s.closed ? month(s.closed) : null, // último mês com fechamento já tratado
    lastBackup: s.lastBackup ? date(s.lastBackup) : null,
  };
}
