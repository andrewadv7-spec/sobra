import { EXPENSE, INCOME, FIXED, budgets, iso, shiftMonth, summary, goalStatus, emptyState, parseState, activeIn, editRecurring, removeRecurring, incomeOf, incomeGoalStatus, planItem, partNo, MAX_PARTS, cycleOf, cycleStart, cycleEnd, bills, paidKey, closing, compare, dueDate, daysBetween, goalHistory, upcoming, lastMonth, dueSoon } from './calc.js';

const KEY = 'sobra:v1';
const $ = s => document.querySelector(s);
const view = $('#view'), sheet = $('#sheet'), toast = $('#toast');
const today = () => iso(new Date());
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const money = c => brl.format(c / 100).replace('-', '−');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const asDate = d => new Date(d + 'T12:00');
const monthName = ym => { const s = asDate(ym + '-01').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
const dayName = d => d === today() ? 'Hoje' : asDate(d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
const shortMonth = m => asDate(m + '-01').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
const compact = c => c >= 100000 ? (c / 100000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : Math.round(c / 100).toLocaleString('pt-BR');
const cyc = d => cycleOf(d, state.startDay);
const thisMonth = () => cyc(today());
const shortDate = d => asDate(d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
const period = m => state.startDay === 1 ? '' : `${shortDate(cycleStart(m, state.startDay))} a ${shortDate(cycleEnd(m, state.startDay))}`;
const longDate = d => asDate(d).toLocaleDateString('pt-BR');

let state = emptyState(), broken = false, tab = 'month', ym, lastDay = today(), picked = null;
try { const raw = localStorage.getItem(KEY); if (raw) state = parseState(raw); }
catch { broken = true; } // não sobrescreve dados que não conseguimos ler
ym = thisMonth();
// Quem ainda não tinha fechamento começa a contar do mês atual.
if (!state.closed) { state.closed = shiftMonth(ym, -1); if (!broken && localStorage.getItem(KEY)) try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* tenta de novo no próximo salvamento */ } }

function commit(next) {
  if (broken) { say('Os dados salvos estão ilegíveis. Restaure um backup em Ajustes, no fim da tela Mês.'); return false; }
  try { localStorage.setItem(KEY, JSON.stringify(next)); }
  catch { say('Não foi possível salvar neste aparelho.'); return false; }
  state = next; render(); return true;
}
let timer;
function say(text, undo) {
  clearTimeout(timer);
  toast.innerHTML = `<span>${esc(text)}</span>${undo ? '<button>Desfazer</button>' : ''}`;
  if (undo) toast.querySelector('button').onclick = () => { toast.hidden = true; undo(); };
  toast.hidden = false;
  timer = setTimeout(() => { toast.hidden = true; }, undo ? 7000 : 4000);
}

/* ---------- Telas ---------- */
const txItem = t => `<li><button class="row item" data-act="edit" data-id="${esc(t.id)}"><span><b>${esc(t.note || t.cat)}</b><small>${dayName(t.date)}${t.note ? ' · ' + esc(t.cat) : ''}</small></span><span class="${t.type === 'income' ? 'good' : 'bad'}">${t.type === 'income' ? '+' : '−'} ${money(t.amount)}</span></button></li>`;
const newest = list => list.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

// Parcelas: "Bicicleta · Parcela 3/10".
const planRow = (r, m) => { const n = partNo(r, m), rest = r.parts - n;
  return `<li><button class="row item" data-act="plan-edit" data-id="${esc(r.id)}"><span><b>${esc(r.name)}</b><small>${n < 1 ? `${r.parts} parcelas a partir de ${monthName(r.from).toLowerCase()}` : `Parcela ${n}/${r.parts} · ${rest ? 'faltam ' + money(rest * r.amount) : 'última parcela'}`}</small></span><span>− ${money(r.amount)}</span></button></li>`; };

const onlyMonth = m => monthName(m).split(' ')[0];

function closingCard() {
  const c = closing(state, today());
  if (!c) return '';
  const name = onlyMonth(c.ym);
  if (c.left < 0) return `<section class="card look closing"><h2>${name} fechou</h2><p>Faltaram <b class="bad">${money(-c.left)}</b>: os gastos passaram da renda.</p><div class="acts"><button class="soft" data-act="close-skip">Entendi</button></div></section>`;
  return `<section class="card look closing"><h2>${name} fechou</h2><p>Sobraram <b>${money(c.left)}</b>${c.unused ? `, já com ${money(c.unused)} de gastos previstos que você não usou` : ''}. Guarde em uma meta ou traga para este mês.</p>
    <div class="acts"><button class="primary" data-act="surplus" data-id="${c.ym}">Usar a sobra</button><button class="soft" data-act="close-skip">Deixar lá</button></div></section>`;
}

function dueText(due, paid, current) {
  if (!due) return '';
  if (paid || !current) return `Vencimento ${shortDate(due)}`;
  const n = due >= today() ? daysBetween(today(), due) - 1 : 1 - daysBetween(due, today());
  // Vermelho até 5 dias (ou vencida), amarelo até 10, verde acima disso.
  const color = n <= 5 ? 'bad' : n <= 10 ? 'warn' : 'good';
  const text = n < -1 ? `Venceu há ${-n} dias` : n === -1 ? 'Venceu ontem' : n === 0 ? 'Vence hoje' : n === 1 ? 'Vence amanhã' : `Vence em ${shortDate(due)}`;
  return `<b class="${color}">${text}</b>`;
}

// "live": mostra quanto falta para vencer; "tick": permite marcar como paga.
function billRow({ r, paid, due }, m, live, tick) {
  const n = r.parts && partNo(r, m), rest = r.parts - n;
  return `<li class="${paid ? 'paid' : ''}">${tick ? `<button class="tick" role="checkbox" aria-checked="${paid}" aria-label="${esc(r.name)}: paga" data-act="pay" data-id="${esc(r.id)}" data-month="${m}"><i>${paid ? '✓' : ''}</i></button>` : ''}
      <button class="row item" data-act="${r.parts ? 'plan-edit' : 'rec-edit'}" data-id="${esc(r.id)}"><span><b>${esc(r.name)}</b><small>${paid ? 'Paga · ' : ''}${r.parts ? `Parcela ${n}/${r.parts}${paid ? '' : rest ? ' · faltam ' + money(rest * r.amount) : ' · última parcela'}` : esc(r.cat)}${due ? `<br>${dueText(due, paid, live)}` : ''}</small></span><span>${money(r.amount)}</span></button></li>`;
}

function billsSection(m, current) {
  const b = bills(state, m), future = m > thisMonth();
  let html = '';
  if (b.items.length) html = `<h2>Contas do mês</h2>${current ? `<p class="under">${b.open ? `Falta pagar <b>${money(b.open)}</b>. Esse valor já foi descontado da sobra.` : '<span class="good">Tudo pago neste mês.</span>'}</p>` : future ? `<p class="under">Total: <b>${money(b.total)}</b></p>` : ''}
  <ul class="card list bills">${b.items.map(i => billRow(i, m, current, !future)).join('')}</ul>`;
  if (!current) return html;
  const soon = dueSoon(state, m), next = shiftMonth(m, 1), name = onlyMonth(next).toLowerCase();
  if (!soon.length) return html;
  const open = soon.reduce((a, i) => a + (i.paid ? 0 : i.r.amount), 0);
  return `${html}<h2>Vencem antes de você receber</h2><p class="under">${open ? `Separe <b>${money(open)}</b>. São contas de ${name}, então ainda não saíram da sobra deste mês.` : `<span class="good">Tudo pago.</span> São contas de ${name}.`}</p>
  <ul class="card list bills">${soon.map(i => billRow(i, next, true, true)).join('')}</ul>`;
}

// Gastos previstos (mercado, lazer): quanto já foi usado e o que resta.
function budgetSection(m, current) {
  const list = m > thisMonth() ? [] : budgets(state, m);
  if (!list.length) return '';
  const where = a => { const g = a.goal && goal(a.goal); return a.to ? 'o previsto de ' + a.to : g ? 'a meta ' + g.name : 'a sobra do mês'; };
  return `<h2>Gastos previstos</h2><ul class="card list budgets">${list.map(b => {
    const over = b.rest < 0, color = over ? 'bad' : 'good', full = b.planned ? Math.min(100, b.used / b.planned * 100) : b.used ? 100 : 0;
    const status = over ? `Passou ${money(-b.rest)}` : !b.rest ? 'Usou tudo' : current ? `Restam ${money(b.rest)}` : `Sobraram ${money(b.rest)}`;
    return `<li><div class="row"><b>${esc(b.name)}</b><span class="nums"><b class="${color}">${money(b.used)}</b> <span class="mute">de ${money(b.planned)}</span></span></div>
      <div class="bar ${color}"><i style="width:${full}%"></i></div>
      <div class="row foot"><span class="small ${over ? 'bad' : 'mute'}">${status}</span>${current && b.rest > 0 ? `<button class="soft" data-act="direct" data-id="${esc(b.cat)}">Direcionar</button>` : ''}</div>
      ${b.moved.map(a => `<div class="row foot"><span class="small mute">${money(a.amount)} para ${esc(where(a))}</span>${current ? `<button class="small" data-act="direct-del" data-id="${esc(a.id)}">Desfazer</button>` : ''}</div>`).join('')}</li>`; }).join('')}</ul>`;
}

function compareSection(m) {
  const c = compare(state, m, today());
  if (!c || m > thisMonth() || (c.since && m !== thisMonth())) return '';
  if (c.since) return `<h2>Comparação</h2><div class="card empty"><p>Começa em ${shortDate(c.since)}, quando houver um mês inteiro de lançamentos para comparar.</p></div>`;
  const name = onlyMonth(c.prev).toLowerCase(), rows = c.rows.filter(r => r.diff).slice(0, 5);
  const word = d => d > 0 ? `<b class="bad">↑ ${money(d)} a mais</b>` : `<b class="good">↓ ${money(-d)} a menos</b>`;
  return `<h2>Comparado com ${name}</h2><section class="card"><p>${c.diff ? `Você lançou ${word(c.diff)} em gastos` : 'Você lançou o mesmo valor em gastos'}${c.current ? ` que até este mesmo dia de ${name}` : ` que em ${name}`}.</p>
    ${rows.length ? `<ul class="cmp">${rows.map(r => `<li class="row"><span><b>${esc(r.cat)}</b><small class="mute">${money(r.before)} → ${money(r.now)}</small></span><span class="small">${word(r.diff)}</span></li>`).join('')}</ul>` : ''}</section>`;
}

function carrySection(m) {
  const list = state.carry.filter(c => c.from === m || c.to === m);
  return list.length ? `<h2>Sobras movidas</h2><ul class="card list">${list.map(c => `<li class="row"><span>${c.to === m ? `Veio de ${onlyMonth(c.from).toLowerCase()}` : `Foi para ${onlyMonth(c.to).toLowerCase()}`}<br><b>${money(c.amount)}</b></span><button data-act="carry-del" data-id="${esc(c.id)}">Desfazer</button></li>`).join('')}</ul>` : '';
}

function monthView() {
  const r = summary(state, ym, today());
  const list = newest(state.tx.filter(t => cyc(t.date) === ym)), future = ym > thisMonth();
  const flex = n => `flex:${Math.max(0, n)} 0 0`;
  const end = cycleEnd(ym, state.startDay), wait = Math.round((asDate(end) - asDate(today())) / 864e5) + 1;
  let look = '';
  if (r.current && !r.income) look = `<section class="card look"><p>Comece cadastrando sua renda fixa. Ela entra sozinha todo mês.</p><button class="primary" data-act="rec-new" data-id="income">Cadastrar renda fixa</button></section>`;
  else if (r.current) {
    look = r.perDay > 0 ? `<p>Dá para gastar até <b>${money(r.perDay)}</b> por dia até ${shortDate(end)}. ${wait === 1 ? 'Você recebe amanhã.' : `Faltam ${wait} dias para você receber.`}</p>` : `<p class="bad">Não há mais folga para gastar neste mês.</p>`;
    look += r.forecast === null ? '' : r.forecast >= 0 ? `<p>No ritmo atual, o mês fecha com <b>${money(r.forecast)}</b> sobrando.</p>`
      : `<p>No ritmo atual, vão <b class="bad">faltar ${money(-r.forecast)}</b> até ${shortDate(end)}.</p>`;
    look = `<section class="card look">${look}</section>`;
  }
  if (future) {
    const est = r.fixed - bills(state, ym).items.reduce((a, i) => a + i.r.amount, 0);
    look = `<section class="card look"><p>Previsão com a renda fixa, os gastos fixos e as parcelas já cadastrados. Os gastos do dia a dia ainda não entram.</p>${est > 0 ? `<p>Inclui <b>${money(est)}</b> de gastos previstos, como mercado.</p>` : ''}</section>`;
  }
  const max = r.cats[0]?.[1] || 1;
  return `<div class="row monthbar"><button data-act="prev" aria-label="Mês anterior">‹</button><div><h1>${monthName(ym)}</h1><p class="small mute">${period(ym)}</p></div><button data-act="next" aria-label="Próximo mês" ${ym >= lastMonth(state, thisMonth()) ? 'disabled' : ''}>›</button></div>${r.current ? '' : '<button class="soft wide back" data-act="now">Voltar ao mês atual</button>'}${r.current ? closingCard() : ''}
  <section class="card"><p class="mute">${r.current ? 'Ainda sobra' : future ? (r.left < 0 ? 'Deve faltar' : 'Deve sobrar') : 'Sobrou no mês'}</p>
    <p class="big ${r.left < 0 ? 'bad' : ''}">${money(r.left)}</p>
    <div class="split" aria-hidden="true"><i class="c1" style="${flex(r.fixed)}"></i><i class="c2" style="${flex(r.variable)}"></i><i class="c3" style="${flex(r.saved)}"></i><i class="c4" style="${flex(r.left)}"></i></div>
    <dl><div><dt>Renda${r.extra ? ' (com extras)' : ''}</dt><dd>${money(r.income)}</dd></div>
    ${r.carriedIn ? `<div><dt>Sobra de outro mês</dt><dd>${money(r.carriedIn)}</dd></div>` : ''}
    <div><dt><i class="c1"></i>Fixos e parcelas</dt><dd>${money(r.fixed)}</dd></div>
    <div><dt><i class="c2"></i>Outros gastos</dt><dd>${money(r.variable)}</dd></div>
    <div><dt><i class="c3"></i>Guardado em metas</dt><dd>${money(r.saved)}</dd></div>
    ${r.carriedOut ? `<div><dt>Levado para outro mês</dt><dd>${money(r.carriedOut)}</dd></div>` : ''}</dl>
    ${!r.current && !future && r.left > 0 ? `<button class="primary wide use" data-act="surplus" data-id="${ym}">Usar essa sobra</button>` : ''}</section>${look}
  ${carrySection(ym)}
  ${billsSection(ym, r.current)}
  ${budgetSection(ym, r.current)}
  ${r.cats.length ? `<h2>Para onde vai</h2><section class="card">${r.cats.map(([c, v]) => `<div class="cat"><div class="row"><span>${esc(c)}</span><b>${money(v)}</b></div><div class="bar"><i style="width:${v / max * 100}%"></i></div></div>`).join('')}</section>` : ''}
  ${compareSection(ym)}
  ${future && !list.length ? '' : `<h2>Lançamentos</h2>`}${future && !list.length ? '' : list.length ? `<ul class="card list">${list.map(txItem).join('')}</ul>`
    : `<div class="card empty"><p>Nada lançado neste mês. Toque em Lançar para registrar um gasto do dia a dia ou uma renda extra.</p></div>`}
  <button class="soft wide" data-act="backup">Ajustes e backup</button>`;
}

const recurringOf = kind => state.recurring.filter(r => r.kind === kind && (!r.to || r.to >= thisMonth())).sort((a, b) => b.amount - a.amount);
const recItem = r => `<li><button class="row item" data-act="rec-edit" data-id="${esc(r.id)}"><span><b>${esc(r.name)}</b><small>${r.from > thisMonth() ? 'A partir de ' + monthName(r.from).toLowerCase() : r.kind === 'income' ? 'Todo mês' : esc(r.cat) + (r.flex ? ' · previsão' : r.due ? ` · vence dia ${r.due}` : '')}</small></span><span>${money(r.amount)}</span></button></li>`;

function chart() {
  const cur = thisMonth(), goal = state.incomeGoal.monthly;
  const data = [5, 4, 3, 2, 1, 0].map(n => incomeOf(state, shiftMonth(cur, -n)));
  if (!data.some(d => d.total)) return `<div class="card empty"><p>O gráfico aparece quando houver alguma renda cadastrada.</p></div>`;
  const top = Math.max(goal, ...data.map(d => d.total)) * 1.05, pct = v => v / top * 100;
  const sel = data.find(d => d.ym === picked) || data[5], before = data[data.indexOf(sel) - 1];
  const diff = before?.total ? sel.total - before.total : null;
  return `<section class="card"><p class="legend small"><span><i class="c1"></i>Renda fixa</span><span><i class="c2"></i>Extras</span>${goal ? `<span><i class="dash"></i>Meta mensal: ${money(goal)}</span>` : ''}</p>
    <div class="plot">${goal ? `<div class="goalline" style="bottom:${pct(goal)}%"></div>` : ''}${data.map(d => `<button class="col" data-act="pick" data-id="${d.ym}" aria-pressed="${d === sel}" aria-label="${monthName(d.ym)}: ${money(d.total)}">
      <span class="cap">${d.total ? compact(d.total) : ''}</span>${d.extra ? `<i class="c2" style="height:${pct(d.extra)}%"></i>` : ''}${d.fixed ? `<i class="c1" style="height:${pct(d.fixed)}%"></i>` : ''}</button>`).join('')}</div>
    <div class="months" aria-hidden="true">${data.map(d => `<span class="${d === sel ? 'on' : ''}">${shortMonth(d.ym)}</span>`).join('')}</div>
    <p class="pickinfo"><b>${monthName(sel.ym)}: ${money(sel.total)}</b><br><span class="mute small">${money(sel.fixed)} fixa + ${money(sel.extra)} em extras${diff === null ? '' : diff === 0 ? '. Igual ao mês anterior.' : `. ${money(Math.abs(diff))} ${diff > 0 ? 'a mais' : 'a menos'} que no mês anterior.`}</span></p></section>`;
}

function incomeView() {
  const cur = thisMonth(), now = incomeOf(state, cur), g = state.incomeGoal, f = incomeGoalStatus(state, today());
  const fixed = recurringOf('income'), extras = newest(state.tx.filter(t => t.type === 'income' && cyc(t.date) === cur));
  const mp = g.monthly ? Math.min(100, Math.floor(now.total / g.monthly * 100)) : 0;
  const goals = !g.monthly && !g.final ? `<div class="card empty"><p>Defina quanto quer ganhar por mês e o total que quer alcançar. O app acompanha os dois.</p><button class="primary" data-act="income-goal">Definir metas</button></div>`
    : `<section class="card">${g.monthly ? `<div class="row"><span>Meta mensal</span><b>${mp}%</b></div><div class="bar"><i style="width:${mp}%"></i></div>
      <p class="small mute">${money(now.total)} de ${money(g.monthly)}. ${now.total >= g.monthly ? 'Meta do mês batida!' : `Faltam ${money(g.monthly - now.total)}.`}</p>` : ''}
      ${g.final ? `<div class="row ${g.monthly ? 'gap' : ''}"><span>Meta final</span><b>${f.pct}%</b></div><div class="bar"><i style="width:${f.pct}%"></i></div>
      <p class="small mute">${money(f.total)} de ${money(g.final)}, contando desde ${monthName(g.from).toLowerCase()}.</p>
      <p class="small">${f.done ? 'Meta final alcançada!' : f.eta ? `Com ${money(f.pace)} por mês, você chega lá em <b>${monthName(f.eta).toLowerCase()}</b>.` : 'Cadastre sua renda para ver quando você chega lá.'}</p>` : ''}</section>`;
  return `<h1>Renda</h1><p class="big">${money(now.total)}</p><p class="mute">em ${monthName(cur).toLowerCase()}: ${money(now.fixed)} fixa + ${money(now.extra)} em extras</p>
  <div class="row head"><h2>Metas de renda</h2>${g.monthly || g.final ? '<button class="soft" data-act="income-goal">Editar</button>' : ''}</div>${goals}
  <h2>Evolução</h2>${chart()}
  <div class="row head"><h2>Renda fixa</h2><button class="soft" data-act="rec-new" data-id="income">Adicionar</button></div>
  ${fixed.length ? `<ul class="card list">${fixed.map(r => recItem(r)).join('')}</ul>` : '<div class="card empty"><p>Cadastre seu salário uma vez e ele entra sozinho todo mês.</p></div>'}
  <div class="row head"><h2>Extras deste mês</h2><button class="soft" data-act="extra">Adicionar</button></div>
  ${extras.length ? `<ul class="card list">${extras.map(txItem).join('')}</ul>` : '<div class="card empty"><p>Freelance, venda, presente: o que entrar além da renda fixa aparece aqui.</p></div>'}`;
}

function fixedView() {
  const cur = thisMonth(), all = recurringOf('expense'), items = all.filter(x => !x.parts), plans = all.filter(x => x.parts), r = summary(state, cur, today());
  const planned = activeIn(state.recurring, cur).filter(x => x.kind === 'expense').reduce((a, x) => a + x.amount, 0);
  return `<div class="row"><h1>Gastos fixos</h1><button class="soft" data-act="rec-new" data-id="expense">Adicionar</button></div>
  <p class="big">${money(planned)}</p><p class="mute">por mês${r.income && planned ? `, ${Math.round(planned / r.income * 100)}% da renda deste mês` : ''}</p>
  <div class="top">${items.length ? `<ul class="card list">${items.map(x => recItem(x)).join('')}</ul>` : `<div class="card empty"><p>Cadastre aluguel, internet, mercado e outros gastos que se repetem. Eles são descontados sozinhos todo mês.</p><button class="primary" data-act="rec-new" data-id="expense">Adicionar gasto fixo</button></div>`}</div>
  ${plans.length ? `<h2>Parcelados</h2><ul class="card list">${plans.map(x => planRow(x, cur)).join('')}</ul>` : ''}
  ${all.length ? `<h2>Próximos meses</h2><ul class="card list">${upcoming(state, cur, 6).map(u => `<li><button class="row item" data-act="goto" data-id="${u.ym}"><span><b>${monthName(u.ym)}</b><small>${u.parts ? money(u.parts) + ' em parcelas' : 'Sem parcelas'}${u.ending.length ? `<br>Última parcela: ${esc(u.ending.join(', '))}` : ''}</small></span><span>${money(u.total)}</span></button></li>`).join('')}</ul><p class="mute small note">Total de fixos e parcelas de cada mês. Toque em um mês para ver as contas.</p>` : ''}`;
}

// Quanto guardar por mês, recalculado a cada valor guardado ou retirado.
function needText(g, s) {
  const diff = s.need - s.start;
  return `Guarde <b class="ink">${money(s.need)}</b> por mês${s.next ? ' a partir de ' + shortDate(cycleStart(shiftMonth(thisMonth(), 1), state.startDay)) : ''} até ${longDate(g.deadline)}`
    + (Math.abs(diff) > 1 ? `<br>${money(Math.abs(diff))} ${diff < 0 ? 'a menos' : 'a mais'} por mês do que em ${shortDate(cycleStart(thisMonth(), state.startDay))}` : '');
}

function goalsView() {
  const t = today(), all = state.goals.map(g => [g, goalStatus(g, t, state.startDay)]);
  const needNow = all.reduce((a, [, s]) => a + (s.needNow || 0), 0);
  const r = summary(state, cyc(t), t);
  let plan = '';
  if (needNow > 0) {
    plan = `<p>Para manter os prazos, falta guardar <b>${money(needNow)}</b> neste mês.</p>`;
    if (r.forecast !== null) plan += r.forecast >= needNow ? `<p class="good">Cabe na sobra prevista de ${money(r.forecast)}.</p>` : `<p class="bad">A sobra prevista é de ${money(r.forecast)}, então não cobre tudo.</p>`;
    plan = `<section class="card look" style="margin-bottom:12px">${plan}</section>`;
  }
  return `<div class="row" style="margin-bottom:12px"><h1>Metas</h1><button class="soft" data-act="goal-new">Nova meta</button></div>${plan}
  ${all.map(([g, s]) => `<section class="card goal"><div class="row"><h2>${esc(g.name)}</h2><b>${s.pct}%</b></div>
    <div class="bar g"><i style="width:${s.pct}%"></i></div>
    <p>${money(s.saved)} <span class="mute">de ${money(g.target)}</span></p>
    <p class="small ${s.late ? 'bad' : s.done ? 'good' : 'mute'}">${s.done ? 'Meta alcançada' : s.late ? `O prazo venceu em ${longDate(g.deadline)}. Faltam ${money(s.rest)}.` : s.need ? needText(g, s) : `Faltam ${money(s.rest)}, sem prazo`}</p>
    <div class="acts"><button class="primary" data-act="save" data-id="${esc(g.id)}">Guardar</button>${s.saved > 0 ? `<button class="soft" data-act="take" data-id="${esc(g.id)}">Retirar</button>` : ''}<button class="soft" data-act="goal-edit" data-id="${esc(g.id)}">Editar</button></div><button class="soft wide progress" data-act="goal-progress" data-id="${esc(g.id)}">Ver andamento</button></section>`).join('')
    || `<div class="card empty"><p>Crie uma meta para juntar dinheiro, com valor e prazo. O app calcula quanto guardar por mês e desconta isso da sua sobra.</p></div>`}`;
}

function backupView() {
  return `<div class="row" style="margin-bottom:12px"><h1>Ajustes</h1><button class="soft" data-tab="month">Voltar</button></div>
  <section class="card"><label><span>Dia em que você recebe. O mês do app começa nele.</span><select id="startday">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${i + 1 === state.startDay ? 'selected' : ''}>Dia ${i + 1}</option>`).join('')}</select></label></section>
  <h2>Backup</h2>
  <section class="card stack"><p>Seus dados ficam só neste aparelho. Se você desinstalar o app ou trocar de celular sem um backup, eles se perdem.</p>
    <p class="small mute">${state.lastBackup ? 'Último backup: ' + longDate(state.lastBackup) : 'Nenhum backup feito ainda.'}</p>
    <button class="soft" data-act="export" ${broken ? 'disabled' : ''}>Fazer backup</button><button class="soft" data-act="import">Restaurar backup</button>
    <input type="file" id="file" accept=".json,application/json" hidden></section>
  <h2>Começar do zero</h2><section class="card stack"><p>Apaga o que você testou e deixa o app pronto para usar de verdade.</p><button class="soft bad" data-act="reset" ${broken ? 'disabled' : ''}>Escolher o que apagar</button></section>`;
}

function render() {
  view.innerHTML = { month: monthView, income: incomeView, fixed: fixedView, goals: goalsView, backup: backupView }[tab]();
  document.querySelectorAll('nav [data-tab]').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}

/* ---------- Formulários ---------- */
// Os dígitos entram pela direita, como em maquininha: 1250 → R$ 12,50.
const amount = (name, v = 0, cls = '') => `<input name="${name}" class="${cls}" data-money inputmode="numeric" autocomplete="off" value="${money(v)}">`;
const cents = el => +(el.value.replace(/\D/g, '').slice(0, 11) || 0);
document.addEventListener('input', e => {
  if (!e.target.matches('[data-money]')) return;
  e.target.value = money(cents(e.target)); // roda na captura, antes das dicas do formulário
  e.target.setSelectionRange(99, 99);
}, true);
document.addEventListener('input', e => { if (e.target.name === 'parts') e.target.value = e.target.value.replace(/\D/g, ''); }, true);
// Cursor sempre no fim: digitar antes dos zeros multiplicaria o valor.
for (const ev of ['focusin', 'click', 'beforeinput']) document.addEventListener(ev, e => {
  const el = e.target;
  if (el.matches?.('[data-money]') && el.selectionStart === el.selectionEnd) el.setSelectionRange(99, 99);
});
function openSheet(html, onSubmit) {
  sheet.innerHTML = `<form novalidate>${html}</form>`;
  const form = sheet.firstChild;
  form.onsubmit = e => { e.preventDefault(); const msg = onSubmit(form); if (msg) form.querySelector('.err').textContent = msg; else sheet.close(); };
  // O foco vai para o título: sem isso o navegador foca o primeiro campo e abre o teclado.
  const title = form.querySelector('h1');
  title.tabIndex = -1; title.autofocus = true;
  sheet.showModal();
  if (document.activeElement !== title) title.focus();
  return form;
}
const foot = (label, del) => `<p class="err" role="alert"></p><div class="acts2">${del ? `<button type="button" class="bad" data-act="${del}">Excluir</button>` : ''}<button type="button" class="soft" data-act="close">Cancelar</button><button class="primary">${label}</button></div>`;

function txSheet(t, type = t?.type || 'expense') {
  const d = t?.date || (tab !== 'month' || ym === thisMonth() ? today() : cycleStart(ym, state.startDay));
  const chips = ty => { const cs = ty === 'expense' ? EXPENSE : INCOME; const all = t && t.type === ty && !cs.includes(t.cat) ? [...cs, t.cat] : cs;
    return all.map(c => `<label><input type="radio" name="cat" value="${esc(c)}" ${t && t.type === ty && t.cat === c ? 'checked' : ''}><span>${esc(c)}</span></label>`).join(''); };
  const form = openSheet(`<h1>${t ? 'Editar lançamento' : 'Novo lançamento'}</h1>
    <div class="chips two" role="radiogroup" aria-label="Tipo">${[['expense', 'Gasto'], ['income', 'Renda extra']].map(([v, l]) => `<label><input type="radio" name="type" value="${v}" ${v === type ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <label><span id="vlabel">Valor</span>${amount('amount', t?.amount, 'amount')}</label>
    ${t ? '' : `<label id="parts"><span>Quantas parcelas? (deixe 1 se for à vista)</span>${partsInput(1)}</label><p class="small" id="phint" hidden></p>`}
    <fieldset><legend>Categoria</legend><div class="chips" id="cats">${chips(type)}</div></fieldset>
    <label><span>Descrição (opcional)</span><input name="note" maxlength="60" autocomplete="off" value="${esc(t?.note || '')}"></label>
    <label><span id="dlabel">Data</span><input type="date" name="date" value="${d}"></label>${foot('Salvar', t && 'tx-del')}`, f => {
    const item = { id: t?.id || uid(), type: f.type.value, amount: cents(f.amount), cat: f.cat.value, note: f.note.value.trim(), date: f.date.value };
    if (!item.amount) return 'Informe o valor.';
    if (!item.cat) return 'Escolha uma categoria.';
    if (!item.date) return 'Informe a data.';
    if (!t && item.type === 'expense' && f.parts.value !== '1') {
      const parts = +f.parts.value;
      if (!(parts >= 1 && parts <= MAX_PARTS)) return `Informe de 1 a ${MAX_PARTS} parcelas.`;
      if (parts > 1) {
        const plan = planItem({ id: item.id, name: item.note || item.cat, amount: item.amount, cat: item.cat, from: item.date.slice(0, 7), parts, due: +item.date.slice(8) });
        if (!commit({ ...state, recurring: [...state.recurring, plan] })) return 'Não foi possível salvar.';
        return say(`${parts} parcelas salvas, até ${monthName(plan.to).toLowerCase()}`);
      }
    }
    const ok = commit({ ...state, tx: t ? state.tx.map(x => x.id === t.id ? item : x) : [...state.tx, item] });
    if (!ok) return 'Não foi possível salvar.';
    say(cyc(item.date) === (tab === 'month' ? ym : thisMonth()) ? 'Lançamento salvo' : `Salvo em ${monthName(cyc(item.date))}`);
  });
  form.querySelectorAll('[name=type]').forEach(r => { r.onchange = () => { form.querySelector('#cats').innerHTML = chips(r.value); hint(); }; });
  const hint = () => {
    if (t) return;
    const exp = form.type.value === 'expense', n = +form.parts.value, many = exp && n > 1 && n <= MAX_PARTS;
    form.querySelector('#parts').hidden = !exp;
    form.querySelector('#vlabel').textContent = many ? 'Valor de cada parcela' : 'Valor';
    form.querySelector('#dlabel').textContent = many ? 'Data da primeira parcela' : 'Data';
    const p = form.querySelector('#phint');
    p.hidden = !many;
    if (many) p.textContent = planText(n, cents(form.amount), form.date.value.slice(0, 7));
  };
  form.oninput = hint; hint();
  if (!t) form.amount.focus(); // só ao lançar: aqui a pessoa sempre vai digitar
  else sheet.dataset.id = t.id;
}

const partsInput = v => `<input name="parts" inputmode="numeric" autocomplete="off" maxlength="3" value="${v}">`;
const planText = (n, v, from) => `${n} × ${money(v)} = ${money(n * v)}.${from ? ` Última parcela em ${monthName(shiftMonth(from, n - 1)).toLowerCase()}.` : ''}`;

// Corrige o parcelamento inteiro, inclusive as parcelas que já passaram.
function planSheet(r) {
  sheet.dataset.id = r.id;
  const first = r.due ? dueDate(r.due, r.from) : cycleStart(r.from, state.startDay);
  const cats = EXPENSE.includes(r.cat) ? EXPENSE : [...EXPENSE, r.cat];
  const form = openSheet(`<h1>Editar parcelamento</h1><p class="mute small">A mudança vale para todas as parcelas.</p>
    <label><span>Descrição</span><input name="rname" maxlength="60" autocomplete="off" value="${esc(r.name)}"></label>
    <label><span>Valor de cada parcela</span>${amount('amount', r.amount, 'amount')}</label>
    <label><span>Quantas parcelas?</span>${partsInput(r.parts)}</label><p class="small" id="phint"></p>
    <label><span>Data da primeira parcela</span><input type="date" name="date" value="${first}"></label><p class="mute small">As próximas vencem no mesmo dia dos meses seguintes.</p>
    <fieldset><legend>Categoria</legend><div class="chips">${cats.map(c => `<label><input type="radio" name="cat" value="${esc(c)}" ${c === r.cat ? 'checked' : ''}><span>${esc(c)}</span></label>`).join('')}</div></fieldset>
    ${foot('Salvar', 'plan-del')}`, f => {
    const parts = +f.parts.value, name = f.rname.value.trim(), v = cents(f.amount);
    if (!name) return 'Dê uma descrição.';
    if (!v) return 'Informe o valor.';
    if (!(Number.isInteger(parts) && parts >= 1 && parts <= MAX_PARTS)) return `Informe de 1 a ${MAX_PARTS} parcelas.`;
    if (!f.date.value) return 'Informe a data da primeira parcela.';
    const next = planItem({ ...r, name, amount: v, parts, cat: f.cat.value });
    if (f.date.value !== first) Object.assign(next, planItem({ ...next, from: f.date.value.slice(0, 7), due: +f.date.value.slice(8) }));
    if (!commit({ ...state, recurring: state.recurring.map(x => x.id === r.id ? next : x) })) return 'Não foi possível salvar.';
    say('Parcelamento salvo');
  });
  const hint = () => { form.querySelector('#phint').textContent = +form.parts.value > 0 ? planText(+form.parts.value, cents(form.amount), form.date.value.slice(0, 7)) : ''; };
  form.oninput = hint; hint();
}

// Renda fixa ou gasto fixo.
function recSheet(kind, r) {
  if (r) sheet.dataset.id = r.id;
  const inc = kind === 'income', cur = thisMonth(), cat = r?.cat || 'Contas';
  const cats = EXPENSE.includes(cat) || inc ? EXPENSE : [...EXPENSE, cat];
  const form = openSheet(`<h1>${r ? 'Editar' : 'Adicionar'} ${inc ? 'renda fixa' : 'gasto fixo'}</h1>
    ${r && r.from < cur ? '<p class="mute small">A mudança vale deste mês em diante. Os meses anteriores ficam como estão.</p>' : ''}
    <label><span>Nome</span><input name="rname" maxlength="40" autocomplete="off" placeholder="${inc ? 'Salário' : 'Internet'}" value="${esc(r?.name || '')}"></label>
    <label><span>Valor por mês</span>${amount('amount', r?.amount, 'amount')}</label>
    ${inc ? '' : `<fieldset><legend>Categoria</legend><div class="chips">${cats.map(c => `<label><input type="radio" name="cat" value="${esc(c)}" ${c === cat ? 'checked' : ''}><span>${esc(c)}</span></label>`).join('')}</div></fieldset>
    <label class="check"><input type="checkbox" name="flex" ${r?.flex ? 'checked' : ''}><span><b>O valor é uma previsão</b><br>Para gastos como mercado: o que você lançar nesta categoria abate do previsto, em vez de somar.</span></label>
    <label id="due"><span>Dia do vencimento (opcional)</span><select name="due"><option value="">Sem vencimento</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${r?.due === i + 1 ? 'selected' : ''}>Dia ${i + 1}</option>`).join('')}</select></label>`}
    ${r ? '' : `<label><span>Desde</span><select name="from">${Array.from({ length: 13 }, (_, n) => shiftMonth(cur, 1 - n)).map(m => `<option value="${m}" ${m === cur ? 'selected' : ''}>${monthName(m)}</option>`).join('')}</select></label>`}
    ${foot('Salvar', r && 'rec-del')}`, f => {
    const patch = { name: f.rname.value.trim(), amount: cents(f.amount), cat: inc ? 'Renda' : f.cat.value, flex: !inc && f.flex.checked, due: !inc && !f.flex.checked && +f.due.value || undefined };
    if (!patch.name) return 'Dê um nome.';
    if (!patch.amount) return 'Informe o valor.';
    const newId = uid();
    const recurring = r ? editRecurring(state.recurring, r.id, patch, cur, newId) : [...state.recurring, { id: uid(), kind, ...patch, from: f.from.value, to: null }];
    // Se a edição criou uma versão nova do item, a marca de pago deste mês vai junto.
    const paid = r && r.from < cur ? state.paid.map(k => k.slice(8) === r.id && k.slice(0, 7) >= cur ? paidKey(k.slice(0, 7), newId) : k) : state.paid;
    if (!commit({ ...state, recurring, paid })) return 'Não foi possível salvar.';
    const dup = !r && !patch.flex && f.from.value <= cur && state.tx.some(t => t.type === kind && cyc(t.date) === cur && (inc ? t.cat === 'Salário' : t.cat === patch.cat));
    say(dup ? `Salvo. Já existe lançamento de ${inc ? 'Salário' : patch.cat} neste mês: veja se não está repetido.` : 'Salvo');
  });
  // Categorias do dia a dia costumam ser previsão; contas têm valor certo.
  if (!inc) form.querySelectorAll('[name=cat]').forEach(c => { c.onchange = () => { form.flex.checked = !FIXED.has(c.value); dueShown(); }; });
  // Previsão (ex.: mercado) não tem vencimento.
  const dueShown = () => { if (!inc) form.querySelector('#due').hidden = form.flex.checked; };
  form.onchange = dueShown; dueShown();
}

// Mudar o valor cria outra versão do item; todas têm o mesmo tipo e nome.
const sameItem = (x, r) => x.kind === r.kind && !x.parts && x.name === r.name;
function dropRecurring(recurring, text) {
  const before = state.recurring;
  if (commit({ ...state, recurring })) say(text, () => commit({ ...state, recurring: before }));
}
function removeSheet(r) {
  sheet.dataset.id = r.id;
  const ended = r.to && r.to < thisMonth(), active = state.recurring.some(x => sameItem(x, r) && (!x.to || x.to >= thisMonth()));
  openSheet(`<h1>${ended ? esc(r.name) : `Excluir ${esc(r.name)}`}</h1>
    <p>${ended ? `${money(r.amount)} por mês, de ${monthName(r.from).toLowerCase()} a ${monthName(r.to).toLowerCase()}. ${active ? 'Depois disso o valor mudou.' : 'Este item já foi excluído dos meses seguintes.'}` : 'Este item também aparece em meses anteriores. O que você quer fazer?'}</p>
    <div class="stack">${ended ? '' : '<button type="button" class="soft" data-act="rec-end">Excluir deste mês em diante</button>'}
    <button type="button" class="soft bad" data-act="rec-wipe">Apagar de todos os meses</button><button class="primary">Cancelar</button></div>`, () => {});
}

// Começar do zero: apaga só o que estiver marcado.
function resetSheet() {
  const box = (n, t, d) => `<label class="check"><input type="checkbox" name="${n}" checked><span><b>${t}</b><br>${d}</span></label>`;
  openSheet(`<h1>Começar do zero</h1><p>Escolha o que apagar, em todos os meses.</p>
    ${box('tx', 'Lançamentos', 'Gastos, extras, marcas de pago e sobras movidas.')}
    ${box('income', 'Renda', 'Renda fixa e metas de renda.')}
    ${box('fixed', 'Fixos e parcelas', 'Todos os gastos fixos, previstos e parcelamentos.')}
    ${box('goals', 'Metas de economia', 'As metas e tudo o que foi guardado nelas.')}
    <p class="mute small">Se quiser guardar uma cópia, cancele e faça um backup antes.</p>
    <p class="err" role="alert"></p><div class="acts2"><button type="button" class="soft" data-act="close">Cancelar</button><button class="soft bad">Apagar</button></div>`, f => {
    const on = n => f[n].checked, before = state, clean = emptyState();
    if (!['tx', 'income', 'fixed', 'goals'].some(on)) return 'Marque pelo menos um item.';
    const next = { ...state, closed: shiftMonth(thisMonth(), -1),
      recurring: state.recurring.filter(r => !on(r.kind === 'income' ? 'income' : 'fixed')) };
    if (on('tx')) Object.assign(next, { tx: [], paid: [], carry: [], adjust: [] });
    if (on('income')) next.incomeGoal = clean.incomeGoal;
    if (on('goals')) next.goals = [];
    // Metas mantidas: o que já foi juntado vira valor inicial, para não descontar de nenhum mês.
    else if (on('tx')) next.goals = state.goals.map(g => ({ ...g, moves: g.moves.map(m => ({ ...m, initial: true })) }));
    if (!commit(next)) return 'Não foi possível salvar.';
    tab = 'month'; ym = thisMonth(); render(); scrollTo(0, 0);
    say('Dados apagados', () => commit(before));
  });
}

function incomeGoalSheet() {
  const g = state.incomeGoal;
  openSheet(`<h1>Metas de renda</h1>
    <label><span>Meta mensal: quanto quer ganhar por mês</span>${amount('monthly', g.monthly)}</label>
    <label><span>Meta final: total que quer alcançar somando os meses</span>${amount('final', g.final)}</label>
    <label><span>Quanto já conta para a meta final (opcional)</span>${amount('base', g.base)}</label>
    <p class="mute small">Deixe em zero a meta que não quiser usar. A meta final soma toda a sua renda ${g.from ? 'desde ' + monthName(g.from).toLowerCase() : 'a partir deste mês'}.</p>${foot('Salvar metas')}`, f => {
    const final = cents(f.final);
    if (!commit({ ...state, incomeGoal: { monthly: cents(f.monthly), final, base: final ? cents(f.base) : 0, from: final ? g.from || thisMonth() : null } })) return 'Não foi possível salvar.';
    say('Metas salvas');
  });
}

// Metas que ainda recebem dinheiro, a de prazo mais próximo primeiro.
const openGoals = () => state.goals.filter(g => !goalStatus(g, today(), state.startDay).done).sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));

// Usa a sobra de um mês passado: guarda em uma meta ou leva para o mês atual.
function surplusSheet(from) {
  const cur = thisMonth(), left = summary(state, from, today()).left, goals = openGoals();
  const name = onlyMonth(from).toLowerCase(), now = onlyMonth(cur).toLowerCase();
  const options = [...goals.map(g => [g.id, `Meta: ${g.name}`]), ['', `Usar em ${now}`]];
  openSheet(`<h1>Usar a sobra de ${name}</h1><p class="mute small">Disponível: ${money(left)}.</p>
    <label><span>Valor</span>${amount('amount', left, 'amount')}</label>
    <fieldset><legend>Para onde vai</legend><div class="chips">${options.map(([v, l], i) => `<label><input type="radio" name="dest" value="${esc(v)}" ${i ? '' : 'checked'}><span>${esc(l)}</span></label>`).join('')}</div></fieldset>
    <p class="mute small">Na meta, o valor entra no que você já juntou. Em ${now}, ele aumenta a sobra do mês e o quanto dá para gastar por dia.</p>${foot('Confirmar')}`, f => {
    const v = cents(f.amount), id = f.dest.value;
    if (!v) return 'Informe o valor.';
    if (v > left) return `Sobraram ${money(left)} em ${name}.`;
    const next = { ...state, closed: state.closed > from ? state.closed : from };
    if (id) next.goals = state.goals.map(g => g.id === id ? { ...g, moves: [...g.moves, { id: uid(), amount: v, date: cycleEnd(from, state.startDay), initial: false }] } : g);
    else next.carry = [...state.carry, { id: uid(), from, to: cur, amount: v }];
    if (!commit(next)) return 'Não foi possível salvar.';
    say(id ? `${money(v)} guardados em ${goal(id).name}` : `${money(v)} levados para ${now}`);
  });
}

// Tira do previsto o que não vai ser usado e manda para outro lugar.
function directSheet(cat) {
  const cur = thisMonth(), all = budgets(state, cur), b = all.find(x => x.cat === cat);
  const options = [...openGoals().map(g => ['g:' + g.id, `Meta: ${g.name}`]), ...all.filter(x => x.cat !== cat).map(x => ['c:' + x.cat, `Previsto: ${x.name}`]), ['', 'Sobra do mês']];
  openSheet(`<h1>Direcionar de ${esc(b.name)}</h1><p class="mute small">Restam ${money(b.rest)} do previsto. O que você direcionar sai do previsto só neste mês.</p>
    <label><span>Valor</span>${amount('amount', b.rest, 'amount')}</label>
    <fieldset><legend>Para onde vai</legend><div class="chips">${options.map(([v, l], i) => `<label><input type="radio" name="dest" value="${esc(v)}" ${i ? '' : 'checked'}><span>${esc(l)}</span></label>`).join('')}</div></fieldset>${foot('Direcionar')}`, f => {
    const v = cents(f.amount), dest = f.dest.value, id = dest.slice(2);
    if (!v) return 'Informe o valor.';
    if (v > b.rest) return `Restam ${money(b.rest)} neste previsto.`;
    const a = { id: uid(), ym: cur, from: cat, amount: v, to: dest[0] === 'c' ? id : null, goal: null, move: null };
    const next = { ...state };
    if (dest[0] === 'g') {
      Object.assign(a, { goal: id, move: uid() });
      next.goals = state.goals.map(g => g.id === id ? { ...g, moves: [...g.moves, { id: a.move, amount: v, date: today(), initial: false }] } : g);
    }
    next.adjust = [...state.adjust, a];
    if (!commit(next)) return 'Não foi possível salvar.';
    say(`${money(v)} direcionados`);
  });
}

function goalSheet(g) {
  if (g) sheet.dataset.id = g.id;
  const moves = g ? [...g.moves].sort((a, b) => b.date.localeCompare(a.date)) : [];
  openSheet(`<h1>${g ? 'Editar meta' : 'Nova meta'}</h1>
    <label><span>Nome</span><input name="gname" maxlength="40" autocomplete="off" placeholder="Reserva de emergência" value="${esc(g?.name || '')}"></label>
    <label><span>Quanto quer juntar</span>${amount('target', g?.target)}</label>
    ${g ? '' : `<label><span>Quanto já tem (não desconta deste mês)</span>${amount('have')}</label>`}
    <label><span>Prazo (opcional)</span><input type="date" name="deadline" value="${g?.deadline || ''}"></label>
    ${moves.length ? `<div><p class="small mute">Movimentações</p><ul>${moves.map(m => `<li class="row"><span>${longDate(m.date)}${m.initial ? ' · inicial' : ''}</span><span>${money(m.amount)} <button type="button" class="bad" data-act="move-del" data-move="${esc(m.id)}" aria-label="Remover movimentação de ${longDate(m.date)}">Remover</button></span></li>`).join('')}</ul></div>` : ''}
    ${foot('Salvar meta', g && 'goal-del')}`, f => {
    const name = f.gname.value.trim(), target = cents(f.target), deadline = f.deadline.value || null;
    if (!name) return 'Dê um nome para a meta.';
    if (!target) return 'Informe quanto quer juntar.';
    if (deadline && deadline < today() && deadline !== g?.deadline) return 'O prazo precisa ser uma data futura.';
    const have = g ? 0 : cents(f.have);
    const item = g ? { ...state.goals.find(x => x.id === g.id), name, target, deadline }
      : { id: uid(), name, target, deadline, moves: have ? [{ id: uid(), amount: have, date: today(), initial: true }] : [] };
    if (!commit({ ...state, goals: g ? state.goals.map(x => x.id === g.id ? item : x) : [...state.goals, item] })) return 'Não foi possível salvar.';
  });
}

// Linha do que já foi juntado e, se houver prazo, o caminho que falta até a meta.
function goalChart(g, h, end) {
  const W = 340, H = 190, L = 6, R = 334, T = 26, B = 160, n = h.rows.length;
  const last = Math.max(n, end ? partNo({ from: h.rows[0].ym }, end) : n);
  const now = h.rows[n - 1].total, top = Math.max(g.target, ...h.rows.map(r => r.total));
  const x = i => +(L + (R - L) * i / last).toFixed(1), y = v => +(B - (B - T) * Math.max(0, v) / top).toFixed(1);
  const line = [[0, 0], ...h.rows.map((r, i) => [i + 1, r.total])].map(([i, v]) => `${x(i)},${y(v)}`).join(' ');
  const nx = x(n), ny = y(now), anchor = nx < 60 ? 'start' : nx > 280 ? 'end' : 'middle';
  const month = m => `${shortMonth(m)} ${m.slice(0, 4)}`;
  return `<p class="legend small"><span><i class="c3"></i>Juntado</span>${last > n ? '<span><i class="dash"></i>Caminho até o prazo</span>' : ''}</p>
  <svg class="gchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${money(now)} juntados de ${money(g.target)}">
    <line class="ax" x1="${L}" x2="${R}" y1="${y(g.target)}" y2="${y(g.target)}"/><text x="${L}" y="${y(g.target) - 8}">Meta: ${money(g.target)}</text>
    <line class="ax" x1="${L}" x2="${R}" y1="${B}" y2="${B}"/>
    ${last > n ? `<line class="path" x1="${nx}" y1="${ny}" x2="${x(last)}" y2="${y(g.target)}"/>` : ''}
    <polygon class="fill" points="${line} ${nx},${B} ${x(0)},${B}"/><polyline class="line" points="${line}"/><circle cx="${nx}" cy="${ny}" r="5"/>
    <text class="mon" x="${nx}" y="${B + 20}" text-anchor="${anchor}">${month(h.rows[n - 1].ym)}</text>
    ${last > n && R - nx > 130 ? `<text x="${R}" y="${B + 20}" text-anchor="end">${month(end)}</text>` : ''}</svg>`;
}

function progressSheet(g) {
  const s = goalStatus(g, today(), state.startDay), h = goalHistory(g, today(), state.startDay);
  const end = g.deadline && !s.done && !s.late ? cyc(g.deadline) : null;
  let pace = '';
  if (s.done) pace = '<p class="good"><b>Meta alcançada!</b></p>';
  else if (h.pace > 0) {
    const late = end && h.eta ? partNo({ from: end }, h.eta) - 1 : 0, months = k => `${k} ${k === 1 ? 'mês' : 'meses'}`;
    pace = `<p>Você guarda em média <b>${money(h.pace)}</b> por mês.${h.eta ? ` Nesse ritmo, chega lá em <b>${monthName(h.eta).toLowerCase()}</b>${!end ? '.' : late > 0 ? `, <b class="bad">${months(late)} depois do prazo</b>.` : late < 0 ? `, <b class="good">${months(-late)} antes do prazo</b>.` : ', <b class="good">no prazo</b>.'}` : ''}</p>`;
  } else pace = '<p class="mute">O ritmo aparece quando você guardar o primeiro valor.</p>';
  const signed = v => v === 0 ? 'Nada guardado' : `${v > 0 ? '+' : '−'} ${money(Math.abs(v))}`;
  openSheet(`<div><h1>${esc(g.name)}</h1><p class="mute">${money(s.saved)} de ${money(g.target)} (${s.pct}%)${s.done ? '' : `. Faltam ${money(s.rest)}.`}</p></div>
    ${h.rows.length ? `<div>${goalChart(g, h, end)}</div>` : ''}
    <div class="stack">${pace}${s.need ? `<p>Para chegar no prazo: <b>${money(s.need)}</b> por mês.</p>` : s.late ? `<p class="bad">O prazo venceu em ${longDate(g.deadline)}.</p>` : ''}</div>
    ${h.rows.length ? `<div><h2 class="hist">Mês a mês</h2><ul class="cmp">${[...h.rows].reverse().map(r => `<li class="row"><span><b>${monthName(r.ym)}</b><small class="mute">Total: ${money(r.total)}</small></span><span class="small">${r.initial ? `<span class="mute">${money(r.initial)} que já tinha</span>${r.amount ? '<br>' : ''}` : ''}${r.amount || !r.initial ? `<b class="${r.amount > 0 ? 'good' : r.amount < 0 ? 'bad' : 'mute'}">${signed(r.amount)}</b>` : ''}</span></li>`).join('')}</ul></div>` : ''}
    <button class="primary">Fechar</button>`, () => {});
  sheet.scrollTop = 0;
}

function moveSheet(g, sign) {
  const saved = goalStatus(g, today(), state.startDay).saved;
  openSheet(`<h1>${sign > 0 ? 'Guardar em' : 'Retirar de'} ${esc(g.name)}</h1>
    <p class="mute small">${sign > 0 ? 'O valor sai da sobra deste mês.' : `Disponível: ${money(saved)}. O valor volta para a sobra deste mês.`}</p>
    <label><span>Valor</span>${amount('amount', 0, 'amount')}</label>${foot(sign > 0 ? 'Guardar' : 'Retirar')}`, f => {
    const v = cents(f.amount);
    if (!v) return 'Informe o valor.';
    if (sign < 0 && v > saved) return `Você só tem ${money(saved)} nesta meta.`;
    if (!commit({ ...state, goals: state.goals.map(x => x.id === g.id ? { ...x, moves: [...x.moves, { id: uid(), amount: sign * v, date: today(), initial: false }] } : x) })) return 'Não foi possível salvar.';
    say(sign > 0 ? `${money(v)} guardados` : `${money(v)} retirados`);
  });
}

/* ---------- Backup ---------- */
async function exportData() {
  const next = { ...state, lastBackup: today() };
  const file = new File([JSON.stringify(next, null, 1)], `sobra-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return commit({ ...state, lastBackup: today() }); }
    catch (e) { if (e.name === 'AbortError') return; } // senão, tenta baixar
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  commit({ ...state, lastBackup: today() });
}
async function importData(input) {
  const file = input.files[0]; input.value = '';
  if (!file) return;
  let next;
  try { next = parseState(await file.text()); } catch { return say('Este arquivo não é um backup válido do Sobra.'); }
  if (!confirm(`Substituir os dados deste aparelho pelo backup? Ele tem ${next.tx.length} lançamentos e ${next.goals.length} metas.`)) return;
  broken = false;
  if (commit(next)) say('Backup restaurado');
}

/* ---------- Eventos ---------- */
const goal = id => state.goals.find(g => g.id === id);
const actions = {
  prev() { ym = shiftMonth(ym, -1); render(); },
  next() { ym = shiftMonth(ym, 1); render(); },
  now() { ym = thisMonth(); render(); },
  goto(m) { tab = 'month'; ym = m; render(); scrollTo(0, 0); },
  edit: id => txSheet(state.tx.find(t => t.id === id)),
  close: () => sheet.close(),
  'tx-del'() {
    const t = state.tx.find(x => x.id === sheet.dataset.id);
    if (commit({ ...state, tx: state.tx.filter(x => x !== t) })) say('Lançamento excluído', () => commit({ ...state, tx: [...state.tx, t] }));
    sheet.close();
  },
  'rec-new': kind => recSheet(kind),
  'rec-edit': id => { const r = state.recurring.find(x => x.id === id); if (r.to && r.to < thisMonth()) removeSheet(r); else recSheet(r.kind, r); },
  pay(id, el) {
    const m = el.dataset.month, k = paidKey(m, id), was = state.paid.includes(k), y = scrollY;
    commit({ ...state, paid: was ? state.paid.filter(x => x !== k) : [...state.paid, k] });
    scrollTo(0, y);
    view.querySelector(`[data-act=pay][data-month="${m}"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  },
  surplus: surplusSheet,
  direct: directSheet,
  'direct-del'(id) {
    const a = state.adjust.find(x => x.id === id), before = { adjust: state.adjust, goals: state.goals };
    const goals = state.goals.map(g => g.id === a.goal ? { ...g, moves: g.moves.filter(m => m.id !== a.move) } : g);
    if (goals.some(g => g.id === a.goal && g.moves.reduce((t, m) => t + m.amount, 0) < 0)) return say('Esse valor já foi retirado da meta.');
    if (commit({ ...state, goals, adjust: state.adjust.filter(x => x !== a) })) say('O valor voltou para o previsto', () => commit({ ...state, ...before }));
  },
  'carry-del'(id) {
    const before = state.carry;
    if (commit({ ...state, carry: before.filter(c => c.id !== id) })) say('A sobra voltou para o mês de origem', () => commit({ ...state, carry: before }));
  },
  'close-skip'() {
    const before = state.closed;
    if (commit({ ...state, closed: closing(state, today()).ym })) say('Fechamento concluído', () => commit({ ...state, closed: before }));
  },
  'plan-edit': id => planSheet(state.recurring.find(x => x.id === id)),
  'plan-del'() {
    const before = state.recurring;
    if (commit({ ...state, recurring: before.filter(x => x.id !== sheet.dataset.id) })) say('Parcelamento excluído, com todas as parcelas', () => commit({ ...state, recurring: before }));
    sheet.close();
  },
  'rec-del'() {
    const r = state.recurring.find(x => x.id === sheet.dataset.id);
    sheet.close();
    if (r.from < thisMonth()) removeSheet(r); else dropRecurring(state.recurring.filter(x => x !== r), 'Excluído');
  },
  'rec-end': () => { sheet.close(); dropRecurring(removeRecurring(state.recurring, sheet.dataset.id, thisMonth()), 'Excluído deste mês em diante'); },
  'rec-wipe'() {
    const r = state.recurring.find(x => x.id === sheet.dataset.id);
    sheet.close();
    dropRecurring(state.recurring.filter(x => !sameItem(x, r)), 'Apagado de todos os meses');
  },
  reset: resetSheet,
  'income-goal': incomeGoalSheet,
  extra: () => txSheet(null, 'income'),
  pick(id) { picked = id; render(); view.querySelector(`[data-act=pick][data-id="${id}"]`)?.focus({ preventScroll: true }); },
  backup() { tab = 'backup'; render(); scrollTo(0, 0); },
  'goal-new': () => goalSheet(),
  'goal-progress': id => progressSheet(goal(id)),
  'goal-edit': id => goalSheet(goal(id)),
  'goal-del'() {
    const g = goal(sheet.dataset.id);
    if (commit({ ...state, goals: state.goals.filter(x => x !== g) })) say('Meta excluída', () => commit({ ...state, goals: [...state.goals, g] }));
    sheet.close();
  },
  'move-del'(_, el) {
    const g = goal(sheet.dataset.id), moves = g.moves.filter(m => m.id !== el.dataset.move);
    if (moves.reduce((a, m) => a + m.amount, 0) < 0) { sheet.querySelector('.err').textContent = 'Remova antes as retiradas que dependem deste valor.'; return; }
    if (commit({ ...state, goals: state.goals.map(x => x === g ? { ...x, moves } : x) })) el.closest('li').remove();
  },
  save: id => moveSheet(goal(id), 1),
  take: id => moveSheet(goal(id), -1),
  export: exportData,
  import: () => $('#file').click(),
};
document.addEventListener('click', e => {
  if (e.target === sheet) return sheet.close();
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab) { tab = b.dataset.tab; render(); scrollTo(0, 0); }
  else if (b.id === 'add') txSheet(null, tab === 'income' ? 'income' : 'expense');
  else if (b.dataset.act) actions[b.dataset.act](b.dataset.id, b);
});
document.addEventListener('change', e => { if (e.target.id === 'file') importData(e.target);
  if (e.target.id === 'startday' && commit({ ...state, startDay: +e.target.value })) { ym = thisMonth(); say(`O mês agora começa no dia ${state.startDay}`); }
});
// O app pode ficar aberto de um dia (ou mês) para o outro.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || today() === lastDay) return;
  if (ym === cyc(lastDay)) ym = thisMonth();
  lastDay = today(); render();
});
// Outra aba ou janela mudou os dados.
addEventListener('storage', e => { if (e.key === KEY && e.newValue) try { state = parseState(e.newValue); render(); } catch { /* mantém o atual */ } });

render();
if (broken) say('Os dados salvos estão ilegíveis. Restaure um backup em Ajustes, no fim da tela Mês.');
navigator.storage?.persist?.();
if (navigator.serviceWorker) {
  // Versão nova instalada: recarrega, a menos que a pessoa esteja preenchendo algo.
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!sheet.open) location.reload(); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
}
