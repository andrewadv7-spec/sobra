import { EXPENSE, INCOME, iso, shiftMonth, summary, goalStatus, emptyState, parseState } from './calc.js';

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
const longDate = d => asDate(d).toLocaleDateString('pt-BR');

let state = emptyState(), broken = false, tab = 'month', ym = today().slice(0, 7), lastDay = today();
try { const raw = localStorage.getItem(KEY); if (raw) state = parseState(raw); }
catch { broken = true; } // não sobrescreve dados que não conseguimos ler

function commit(next) {
  if (broken) { say('Os dados salvos estão ilegíveis. Restaure um backup em Ajustes.'); return false; }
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
function monthView() {
  const r = summary(state, ym, today()), now = today().slice(0, 7);
  const list = state.tx.filter(t => t.date.startsWith(ym)).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const rest = Math.max(0, r.left), flex = n => `flex:${Math.max(0, n)} 0 0`;
  let look = '';
  if (r.current) {
    if (!r.hasIncome) look = `<p>Lance sua renda ou informe a renda prevista em Ajustes para ver quanto vai sobrar.</p>`;
    else {
      look = r.forecast === null
        ? `<p class="mute">A previsão do fim do mês aparece depois de 5 dias de registros.</p>`
        : r.forecast >= 0 ? `<p>No ritmo atual, o mês fecha com <b>${money(r.forecast)}</b> sobrando.</p>`
          : `<p>No ritmo atual, vão <b class="bad">faltar ${money(-r.forecast)}</b> até o fim do mês.</p>`;
      look += r.perDay > 0 ? `<p>Dá para gastar até <b>${money(r.perDay)}</b> por dia sem fechar no vermelho.</p>`
        : `<p class="bad">Não há mais folga para gastar neste mês.</p>`;
    }
    look = `<section class="card look">${look}</section>`;
  }
  const max = r.cats[0]?.[1] || 1;
  return `<div class="row monthbar"><button data-act="prev" aria-label="Mês anterior">‹</button><h1>${monthName(ym)}</h1><button data-act="next" aria-label="Próximo mês" ${ym >= now ? 'disabled' : ''}>›</button></div>
  <section class="card"><p class="mute">${r.current ? 'Sobra até agora' : 'Sobrou no mês'}</p>
    <p class="big ${r.left < 0 ? 'bad' : ''}">${money(r.left)}</p>
    <div class="split" aria-hidden="true"><i class="c1" style="${flex(r.spent)}"></i><i class="c2" style="${flex(r.saved)}"></i><i class="c3" style="${flex(rest)}"></i></div>
    <dl><div><dt>Recebido</dt><dd>${money(r.income)}</dd></div>
    <div><dt><i class="c1"></i>Gasto</dt><dd>${money(r.spent)}</dd></div>
    <div><dt><i class="c2"></i>Guardado em metas</dt><dd>${money(r.saved)}</dd></div></dl></section>${look}
  ${r.cats.length ? `<h2>Para onde foi</h2><section class="card">${r.cats.map(([c, v]) => `<div class="cat"><div class="row"><span>${esc(c)}</span><b>${money(v)}</b></div><div class="bar"><i style="width:${v / max * 100}%"></i></div></div>`).join('')}</section>` : ''}
  <h2>Lançamentos</h2>${list.length ? `<ul class="card list">${list.map(t => `<li><button class="row item" data-act="edit" data-id="${esc(t.id)}"><span><b>${esc(t.note || t.cat)}</b><small>${dayName(t.date)}${t.note ? ' · ' + esc(t.cat) : ''}</small></span><span class="${t.type === 'income' ? 'good' : ''}">${t.type === 'income' ? '+' : '−'} ${money(t.amount)}</span></button></li>`).join('')}</ul>`
    : `<div class="card empty"><p>Nada lançado neste mês. Toque em Lançar para registrar um gasto ou uma receita.</p></div>`}`;
}

function goalsView() {
  const t = today(), all = state.goals.map(g => [g, goalStatus(g, t)]);
  const needNow = all.reduce((a, [, s]) => a + (s.needNow || 0), 0);
  const r = summary(state, t.slice(0, 7), t);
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
    <p class="small ${s.late ? 'bad' : s.done ? 'good' : 'mute'}">${s.done ? 'Meta alcançada' : s.late ? `O prazo venceu em ${longDate(g.deadline)}. Faltam ${money(s.rest)}.` : s.need ? `${money(s.need)} por mês até ${longDate(g.deadline)}` : `Faltam ${money(s.rest)}, sem prazo`}</p>
    <div class="acts"><button class="primary" data-act="save" data-id="${esc(g.id)}">Guardar</button>${s.saved > 0 ? `<button class="soft" data-act="take" data-id="${esc(g.id)}">Retirar</button>` : ''}<button class="soft" data-act="goal-edit" data-id="${esc(g.id)}">Editar</button></div></section>`).join('')
    || `<div class="card empty"><p>Crie uma meta com valor e prazo. O app calcula quanto guardar por mês e desconta isso da sua sobra.</p></div>`}`;
}

function settingsView() {
  return `<h1 style="margin-bottom:12px">Ajustes</h1>
  <form class="card" id="prefs"><p class="mute small">Usados na previsão enquanto você ainda não lançou a renda e as contas do mês.</p>
    <label><span>Renda mensal prevista</span>${amount('income', state.settings.income)}</label>
    <label><span>Total de gastos fixos por mês (moradia, contas, assinaturas, educação)</span>${amount('fixed', state.settings.fixed)}</label>
    <button class="primary">Salvar previsão</button></form>
  <h2>Backup</h2><section class="card stack"><p class="small">Seus dados ficam só neste aparelho. Se você desinstalar o app ou trocar de celular sem um backup, eles se perdem.</p>
    <p class="small mute">${state.lastBackup ? 'Último backup: ' + longDate(state.lastBackup) : 'Nenhum backup feito ainda.'}</p>
    <button class="soft" data-act="export" ${broken ? 'disabled' : ''}>Fazer backup</button><button class="soft" data-act="import">Restaurar backup</button>
    <input type="file" id="file" accept=".json,application/json" hidden></section>`;
}

function render() {
  view.innerHTML = { month: monthView, goals: goalsView, settings: settingsView }[tab]();
  document.querySelectorAll('[data-tab]').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}

/* ---------- Formulários ---------- */
// Os dígitos entram pela direita, como em maquininha: 1250 → R$ 12,50.
const amount = (name, v = 0, cls = '') => `<input name="${name}" class="${cls}" data-money inputmode="numeric" autocomplete="off" value="${money(v)}">`;
const cents = el => +(el.value.replace(/\D/g, '').slice(0, 11) || 0);
document.addEventListener('input', e => {
  if (!e.target.matches('[data-money]')) return;
  e.target.value = money(cents(e.target));
  e.target.setSelectionRange(99, 99);
});
// Cursor sempre no fim: digitar antes dos zeros multiplicaria o valor.
for (const ev of ['focusin', 'click', 'beforeinput']) document.addEventListener(ev, e => {
  const el = e.target;
  if (el.matches?.('[data-money]') && el.selectionStart === el.selectionEnd) el.setSelectionRange(99, 99);
});
function openSheet(html, onSubmit) {
  sheet.innerHTML = `<form novalidate>${html}</form>`;
  const form = sheet.firstChild;
  form.onsubmit = e => { e.preventDefault(); const msg = onSubmit(form); if (msg) form.querySelector('.err').textContent = msg; else sheet.close(); };
  sheet.showModal();
  return form;
}
const foot = (label, del) => `<p class="err" role="alert"></p><div class="acts2">${del ? `<button type="button" class="bad" data-act="${del}">Excluir</button>` : ''}<button type="button" class="soft" data-act="close">Cancelar</button><button class="primary">${label}</button></div>`;

function txSheet(t) {
  const type = t?.type || 'expense';
  const d = t?.date || (ym === today().slice(0, 7) ? today() : ym + '-01');
  const chips = ty => { const cs = ty === 'expense' ? EXPENSE : INCOME; const all = t && t.type === ty && !cs.includes(t.cat) ? [...cs, t.cat] : cs;
    return all.map(c => `<label><input type="radio" name="cat" value="${esc(c)}" ${t && t.type === ty && t.cat === c ? 'checked' : ''}><span>${esc(c)}</span></label>`).join(''); };
  const form = openSheet(`<h1>${t ? 'Editar lançamento' : 'Novo lançamento'}</h1>
    <div class="chips two" role="radiogroup" aria-label="Tipo">${[['expense', 'Gasto'], ['income', 'Receita']].map(([v, l]) => `<label><input type="radio" name="type" value="${v}" ${v === type ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <label><span>Valor</span>${amount('amount', t?.amount, 'amount')}</label>
    <fieldset><legend>Categoria</legend><div class="chips" id="cats">${chips(type)}</div></fieldset>
    <label><span>Descrição (opcional)</span><input name="note" maxlength="60" autocomplete="off" value="${esc(t?.note || '')}"></label>
    <label><span>Data</span><input type="date" name="date" value="${d}"></label>${foot('Salvar', t && 'tx-del')}`, f => {
    const item = { id: t?.id || uid(), type: f.type.value, amount: cents(f.amount), cat: f.cat.value, note: f.note.value.trim(), date: f.date.value };
    if (!item.amount) return 'Informe o valor.';
    if (!item.cat) return 'Escolha uma categoria.';
    if (!item.date) return 'Informe a data.';
    const ok = commit({ ...state, tx: t ? state.tx.map(x => x.id === t.id ? item : x) : [...state.tx, item] });
    if (!ok) return 'Não foi possível salvar.';
    say(item.date.startsWith(ym) ? 'Lançamento salvo' : `Salvo em ${monthName(item.date.slice(0, 7))}`);
  });
  form.querySelectorAll('[name=type]').forEach(r => { r.onchange = () => { form.querySelector('#cats').innerHTML = chips(r.value); }; });
  if (!t) form.amount.focus();
  else sheet.dataset.id = t.id;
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

function moveSheet(g, sign) {
  const saved = goalStatus(g, today()).saved;
  openSheet(`<h1>${sign > 0 ? 'Guardar em' : 'Retirar de'} ${esc(g.name)}</h1>
    <p class="mute small">${sign > 0 ? 'O valor sai da sobra deste mês.' : `Disponível: ${money(saved)}. O valor volta para a sobra deste mês.`}</p>
    <label><span>Valor</span>${amount('amount', 0, 'amount')}</label>${foot(sign > 0 ? 'Guardar' : 'Retirar')}`, f => {
    const v = cents(f.amount);
    if (!v) return 'Informe o valor.';
    if (sign < 0 && v > saved) return `Você só tem ${money(saved)} nesta meta.`;
    if (!commit({ ...state, goals: state.goals.map(x => x.id === g.id ? { ...x, moves: [...x.moves, { id: uid(), amount: sign * v, date: today(), initial: false }] } : x) })) return 'Não foi possível salvar.';
    say(sign > 0 ? `${money(v)} guardados` : `${money(v)} retirados`);
  }).amount.focus();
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
  edit: id => txSheet(state.tx.find(t => t.id === id)),
  close: () => sheet.close(),
  'tx-del'() {
    const t = state.tx.find(x => x.id === sheet.dataset.id);
    if (commit({ ...state, tx: state.tx.filter(x => x !== t) })) say('Lançamento excluído', () => commit({ ...state, tx: [...state.tx, t] }));
    sheet.close();
  },
  'goal-new': () => goalSheet(),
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
  else if (b.id === 'add') txSheet();
  else if (b.dataset.act) actions[b.dataset.act](b.dataset.id, b);
});
document.addEventListener('change', e => { if (e.target.id === 'file') importData(e.target); });
document.addEventListener('submit', e => {
  if (e.target.id !== 'prefs') return;
  e.preventDefault();
  if (commit({ ...state, settings: { income: cents(e.target.income), fixed: cents(e.target.fixed) } })) say('Previsão salva');
});
// O app pode ficar aberto de um dia (ou mês) para o outro.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || today() === lastDay) return;
  if (ym === lastDay.slice(0, 7)) ym = today().slice(0, 7);
  lastDay = today(); render();
});
// Outra aba ou janela mudou os dados.
addEventListener('storage', e => { if (e.key === KEY && e.newValue) try { state = parseState(e.newValue); render(); } catch { /* mantém o atual */ } });

render();
if (broken) say('Os dados salvos estão ilegíveis. Restaure um backup em Ajustes.');
navigator.storage?.persist?.();
navigator.serviceWorker?.register('sw.js');
