/* Reelô CRM · app estático (Supabase). Rotas por hash: #/quadro #/leads #/lead/ID #/painel #/importar */
(() => {
const CFG = window.CRM_CONFIG || {};
const ETAPAS = ['Novo','Contatado','Respondeu','Reunião','Proposta','Fechado'];
const TODAS = [...ETAPAS,'Perdido'];
const CANAIS = ['WhatsApp','Ligação','E-mail','Instagram'];
const PAGE = 25;
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const digits = s => String(s || '').replace(/\D/g, '');
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ini = s => (String(s || '?').trim()[0] || '?').toUpperCase();
const ICON = {
  quadro:'<rect x="3" y="3" width="5" height="18" rx="1.5"/><rect x="10" y="3" width="5" height="12" rx="1.5"/><rect x="17" y="3" width="4" height="8" rx="1.5"/>',
  leads:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  painel:'<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  importar:'<path d="M12 15V3M7 8l5-5 5 5M4 17v3a1 1 0 001 1h14a1 1 0 001-1v-3"/>'
};
const STAR = '<svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';

let sb, session = null, me = null, team = [], leads = [], loaded = false, atividades = null;
const S = {
  board: { resp:'', nicho:'', cidade:'', perdidos:false, more:{} },
  list: { q:'', etapa:'', resp:'', nicho:'', nota:'', sosite:false, page:1 },
  painel: { periodo:'7', resp:'' },
  imp: null
};

/* ---------- utilidades ---------- */
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); }
const isAdmin = () => me && me.papel === 'admin';
const nomeDe = id => (team.find(t => t.id === id) || {}).nome || (me && id === me.id ? me.nome : '');
const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0,0,0,0); return x; };
const startOfWeek = () => { const x = startOfDay(); const w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); return x; };
function rel(d) {
  if (!d) return '—';
  const dias = Math.round((startOfDay() - startOfDay(new Date(d))) / 864e5);
  return dias <= 0 ? 'hoje' : dias === 1 ? 'ontem' : 'há ' + dias + ' d';
}
const fmtDT = d => d ? new Date(d).toLocaleString('pt-BR', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : '';
const fmtNota = n => n == null ? '—' : Number(n).toFixed(1).replace('.', ',');
function waLink(l) {
  const w = String(l.whatsapp || '');
  const m = w.match(/wa\.me\/(\d+)/);
  if (m) return 'https://wa.me/' + m[1];
  const t = digits(l.telefone);
  if (t.length === 11 && t[2] === '9') return 'https://wa.me/55' + t;
  return '';
}
const chip = e => `<span class="chip e-${esc(e)}">${esc(e)}</span>`;
const uniq = k => [...new Set(leads.map(l => l[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
function csvOut(rows) {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  return '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n');
}

/* ---------- dados ---------- */
async function fetchAll(table, build) {
  let all = [], from = 0;
  for (;;) {
    const { data, error } = await build(sb.from(table).select('*')).range(from, from + 999);
    if (error) throw error;
    all = all.concat(data);
    if (data.length < 1000) break;
    from += 1000;
  }
  return all;
}
async function loadAll() {
  const { data: p, error } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (error) throw error;
  me = p;
  if (!me) return;
  const { data: t } = await sb.from('profiles').select('*').order('nome');
  team = t || [me];
  leads = await fetchAll('leads', q => q.order('ordem', { ascending: true, nullsFirst: false }).order('created_at', { ascending: true }));
  atividades = null;
  loaded = true;
}
async function loadAtividades() {
  if (atividades) return atividades;
  const desde = new Date(Date.now() - 31 * 864e5).toISOString();
  atividades = await fetchAll('atividades', q => q.gte('created_at', desde).order('created_at', { ascending: false }));
  return atividades;
}
async function logAtv(a) {
  const row = { user_id: me.id, ...a };
  const { error } = await sb.from('atividades').insert(row);
  if (error) console.error(error);
  else if (atividades) atividades.unshift({ ...row, created_at: new Date().toISOString() });
}
async function patchLead(id, patch) {
  const l = leads.find(x => x.id === id);
  const antes = { ...l };
  Object.assign(l, patch);
  const { error } = await sb.from('leads').update(patch).eq('id', id);
  if (error) { Object.assign(l, antes); toast('Não salvou: ' + error.message); throw error; }
}
async function moverEtapa(id, etapa, extra = {}) {
  const l = leads.find(x => x.id === id);
  if (!l || l.etapa === etapa) return;
  const de = l.etapa;
  await patchLead(id, { etapa, ...extra });
  await logAtv({ lead_id: id, tipo: 'etapa', de_etapa: de, para_etapa: etapa, texto: '' });
}

/* ---------- estrutura ---------- */
function shell(active, inner) {
  const nav = [['quadro','Quadro'], ['leads','Leads']];
  if (isAdmin()) nav.push(['painel','Painel'], ['importar','Importar']);
  return `<div class="shell"><aside class="side">
    <div class="logo">Reelô <span class="selo">CRM</span></div>
    <nav class="nav">${nav.map(([k, n]) => `<a href="#/${k}" class="${active === k ? 'on' : ''}"><svg viewBox="0 0 24 24">${ICON[k]}</svg>${n}</a>`).join('')}</nav>
    <div class="sp"></div>
    <div class="me"><div class="av">${esc(ini(me.nome))}</div><div><b>${esc(me.nome || 'Usuário')}</b><small>${isAdmin() ? 'Administrador' : 'Prospector'}</small></div><button data-act="sair">Sair</button></div>
  </aside><main class="main">${inner}</main></div>`;
}
const selOpts = (arr, cur, todos) => `<option value="">${todos}</option>` + arr.map(v => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
const respOpts = cur => `<option value="">Responsável: todos</option>` + team.map(t => `<option value="${t.id}" ${t.id === cur ? 'selected' : ''}>${esc(t.nome)}</option>`).join('');

/* ---------- login ---------- */
function viewLogin(msg) {
  app.innerHTML = `<div class="login"><div class="brand"><div class="logo" style="padding:0">Reelô <span class="selo">CRM</span></div>
    <div><h2>Um olá para<br><em>novas ideias.</em></h2><p style="margin-top:20px;font-size:20px">Prospecção da Reelô, do primeiro contato ao fechamento.</p></div>
    <small>Acesso restrito à equipe Reelô.</small></div>
    <div class="form"><form id="f-login"><h1>Entrar</h1><p class="sec">Use o e-mail e a senha que o Daniel criou para você.</p>
    <div class="field"><label for="em">E-mail</label><input class="in" id="em" type="email" autocomplete="email" required placeholder="voce@reeloagencia.com"></div>
    <div class="field"><label for="pw">Senha</label><input class="in" id="pw" type="password" autocomplete="current-password" required placeholder="••••••••"></div>
    <p class="err" id="login-err">${esc(msg || '')}</p>
    <button type="button" id="esqueci" style="align-self:flex-start;color:var(--aux);font-weight:500;text-decoration:underline">Esqueci minha senha</button>
    <button class="cta" type="submit">Entrar <i>↗</i></button></form></div></div>`;
  $('#esqueci').onclick = () => viewEsqueci();
  $('#f-login').onsubmit = async e => {
    e.preventDefault();
    const btn = $('.cta'); btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: $('#em').value.trim(), password: $('#pw').value });
    btn.disabled = false;
    if (error) $('#login-err').textContent = 'E-mail ou senha incorretos.';
  };
}

/* ---------- esqueci / nova senha ---------- */
function loginFrame(inner) {
  app.innerHTML = `<div class="login"><div class="brand"><div class="logo" style="padding:0">Reelô <span class="selo">CRM</span></div>
    <div><h2>Um olá para<br><em>novas ideias.</em></h2><p style="margin-top:20px;font-size:20px">Prospecção da Reelô, do primeiro contato ao fechamento.</p></div>
    <small>Acesso restrito à equipe Reelô.</small></div><div class="form">${inner}</div></div>`;
}
function viewEsqueci() {
  loginFrame(`<form id="f-esq"><h1>Esqueci a senha</h1><p class="sec">Digite o seu e-mail. Se ele estiver cadastrado, enviamos um link para criar uma nova senha.</p>
    <div class="field"><label for="em2">E-mail</label><input class="in" id="em2" type="email" autocomplete="email" required placeholder="voce@reeloagencia.com"></div>
    <p id="esq-msg" class="sec" role="status"></p>
    <button class="cta" type="submit">Enviar link <i>↗</i></button>
    <button type="button" id="voltar" style="align-self:flex-start;color:var(--aux);font-weight:500;text-decoration:underline">Voltar para o login</button></form>`);
  $('#voltar').onclick = () => viewLogin();
  $('#f-esq').onsubmit = async e => {
    e.preventDefault();
    const btn = $('.cta'); btn.disabled = true;
    const { error } = await sb.auth.resetPasswordForEmail($('#em2').value.trim(), { redirectTo: location.origin + location.pathname });
    btn.disabled = false;
    $('#esq-msg').className = error ? 'err' : 'sec';
    $('#esq-msg').textContent = error
      ? (/rate|seconds|limit/i.test(error.message) ? 'Muitos pedidos seguidos. Espere alguns minutos e tente de novo.' : 'Não foi possível enviar agora. Fale com o Daniel.')
      : 'Pronto. Se o e-mail estiver cadastrado, o link chega em alguns minutos (olhe também o spam).';
  };
}
function viewNovaSenha() {
  loginFrame(`<form id="f-nova"><h1>Nova senha</h1><p class="sec">Crie uma senha com pelo menos 8 caracteres.</p>
    <div class="field"><label for="n1">Nova senha</label><input class="in" id="n1" type="password" autocomplete="new-password" minlength="8" required></div>
    <div class="field"><label for="n2">Repita a senha</label><input class="in" id="n2" type="password" autocomplete="new-password" minlength="8" required></div>
    <p id="nova-msg" class="err" role="status"></p>
    <button class="cta" type="submit">Salvar senha <i>↗</i></button></form>`);
  $('#f-nova').onsubmit = async e => {
    e.preventDefault();
    if ($('#n1').value !== $('#n2').value) { $('#nova-msg').textContent = 'As senhas não são iguais.'; return; }
    const btn = $('.cta'); btn.disabled = true;
    const { error } = await sb.auth.updateUser({ password: $('#n1').value });
    btn.disabled = false;
    if (error) { $('#nova-msg').textContent = /different|same/i.test(error.message) ? 'Use uma senha diferente da anterior.' : 'Não foi possível salvar: ' + error.message; return; }
    S.recovery = false; toast('Senha alterada'); location.hash = '#/quadro'; render();
  };
}

/* ---------- quadro ---------- */
function filtrarBoard() {
  const f = S.board;
  return leads.filter(l => (!f.resp || l.responsavel === f.resp) && (!f.nicho || l.nicho === f.nicho) && (!f.cidade || l.cidade === f.cidade));
}
function cardLead(l) {
  const canal = l.etapa === 'Novo' ? 'Novo' : (l.ultimo_contato ? rel(l.ultimo_contato) : l.etapa);
  return `<a class="lead" href="#/lead/${l.id}" draggable="true" data-id="${l.id}">
    <b>${l.ordem ? '<span class="muted">#' + l.ordem + '</span> ' : ''}${esc(l.nome)}</b><span class="loc">${esc(l.cidade)}${l.uf ? ' · ' + esc(l.uf) : ''}</span>
    <span class="rate">${STAR}<b>${fmtNota(l.nota)}</b><span class="muted">${l.avaliacoes != null ? '(' + l.avaliacoes + ' avaliações)' : ''}</span></span>
    ${l.nicho ? `<span><span class="tag">${esc(l.nicho)}</span></span>` : ''}
    <hr><span class="ft"><span>${esc(canal)}</span><span class="av s" title="${esc(nomeDe(l.responsavel))}">${esc(ini(nomeDe(l.responsavel)))}</span></span></a>`;
}
function viewQuadro() {
  const f = S.board, ls = filtrarBoard();
  const cols = f.perdidos ? TODAS : ETAPAS;
  const emAndamento = ls.filter(l => !['Perdido'].includes(l.etapa)).length;
  const html = `<div class="head"><div><h1>Quadro de prospecção</h1><p class="sub">${ls.length} leads · ${emAndamento} em andamento · ${ls.length - emAndamento} perdidos</p></div>
    <div class="row">${isAdmin() ? `<select class="pill" data-f="resp">${respOpts(f.resp)}</select>` : ''}
    <select class="pill" data-f="nicho">${selOpts(uniq('nicho'), f.nicho, 'Nicho: todos')}</select>
    <select class="pill" data-f="cidade">${selOpts(uniq('cidade'), f.cidade, 'Cidade: todas')}</select>
    <button class="pill" data-act="perdidos">${f.perdidos ? 'Ocultar perdidos' : 'Mostrar perdidos'}</button></div></div>
    <div class="board">${cols.map(e => {
      const arr = ls.filter(l => l.etapa === e).sort((a, b) => (a.ordem ?? 1e9) - (b.ordem ?? 1e9) || new Date(a.created_at) - new Date(b.created_at));
      const lim = f.more[e] || 40;
      return `<section class="col e-${e}" data-etapa="${e}"><div class="col-h"><span class="dot"></span>${e}<span class="cnt">${arr.length}</span></div>
        ${arr.slice(0, lim).map(cardLead).join('') || '<div class="empty">Nenhum lead</div>'}
        ${arr.length > lim ? `<button class="btn g" data-act="mais" data-e="${e}">Mostrar mais (${arr.length - lim})</button>` : ''}</section>`;
    }).join('')}</div>`;
  app.innerHTML = shell('quadro', html);
  bindBoard();
}
function bindBoard() {
  let dragId = null;
  document.querySelectorAll('.lead').forEach(c => {
    c.addEventListener('dragstart', e => { dragId = c.dataset.id; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
    c.addEventListener('dragend', () => c.classList.remove('drag'));
  });
  document.querySelectorAll('.col').forEach(col => {
    col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('over'); });
    col.addEventListener('dragleave', () => col.classList.remove('over'));
    col.addEventListener('drop', async e => {
      e.preventDefault(); col.classList.remove('over');
      const id = dragId || e.dataTransfer.getData('text/plain'); if (!id) return;
      try { await moverEtapa(id, col.dataset.etapa); toast('Movido para ' + col.dataset.etapa); } catch (_) {}
      viewQuadro();
    });
  });
}

/* ---------- lead aberto ---------- */
async function viewLead(id) {
  const l = leads.find(x => x.id === id);
  if (!l) { app.innerHTML = shell('quadro', '<h1>Lead não encontrado</h1><p><a href="#/quadro">Voltar ao quadro</a></p>'); return; }
  const { data: hist } = await sb.from('atividades').select('*').eq('lead_id', id).order('created_at', { ascending: false }).limit(50);
  const idx = TODAS.indexOf(l.etapa);
  const wa = waLink(l);
  const achados = String(l.achado || '').split(' | ').filter(Boolean);
  const sugest = l.etapa === 'Novo' ? 'Contatado' : l.etapa;
  const ev = a => {
    const t = a.tipo === 'etapa' ? `${esc(nomeDe(a.user_id) || 'Alguém')} moveu de ${esc(a.de_etapa)} para ${esc(a.para_etapa)}`
      : a.tipo === 'contato' ? `${esc(nomeDe(a.user_id) || 'Alguém')} registrou ${esc(a.canal)}${a.texto ? ': ' + esc(a.texto) : ''}`
      : a.tipo === 'importacao' ? 'Lead importado' : esc(a.texto);
    return `<div class="ev"><i></i><div><span>${t}</span><small>${fmtDT(a.created_at)}</small></div></div>`;
  };
  const html = `<div class="crumb"><a href="#/quadro">Quadro</a> › <a href="#/quadro">${esc(l.etapa)}</a> › <b>${esc(l.nome)}</b></div>
  <div class="head"><div><div class="row" style="gap:14px"><h1>${esc(l.nome)}</h1>${chip(l.etapa)}</div>
    <p class="sub" style="margin-top:8px">${esc([l.nicho, l.endereco || [l.cidade, l.uf].filter(Boolean).join(' · ')].filter(Boolean).join(' · '))}</p></div>
    <div class="row"><button class="btn g" data-act="perdido">Marcar como perdido</button>
    ${wa ? `<a class="btn s" href="${esc(wa)}" target="_blank" rel="noopener">Abrir WhatsApp</a>` : ''}
    <a class="btn p" href="#reg" data-act="irreg">Registrar contato</a></div></div>
  <div class="steps">${ETAPAS.map((e, i) => `<div class="step ${idx > i ? 'done' : idx === i ? 'now' : ''}" data-act="etapa" data-e="${e}"><i></i>${e}</div>`).join('')}</div>
  <div class="two"><div style="display:flex;flex-direction:column;gap:20px">
    <div class="card"><h3>Contato</h3><div class="kv">
      <div><small>WhatsApp / telefone</small><span>${esc(l.telefone || '—')}</span></div>
      <div><small>Instagram</small><span>${l.instagram ? `<a href="${esc(/^http/.test(l.instagram) ? l.instagram : 'https://' + l.instagram)}" target="_blank" rel="noopener">${esc(l.instagram.replace(/^https?:\/\//, ''))}</a>` : '<span class="muted">Sem perfil encontrado</span>'}</span></div>
      <div><small>Site</small><span>${l.site ? `<a href="${esc(l.site)}" target="_blank" rel="noopener">${esc(l.site.replace(/^https?:\/\//, ''))}</a>` : '<span style="color:var(--error)">Sem site</span>'}</span></div>
      <div><small>Nota no Google</small><span>${fmtNota(l.nota)}${l.avaliacoes != null ? ' · ' + l.avaliacoes + ' avaliações' : ''}</span></div>
      <div><small>Origem</small><span>${esc(l.origem || '—')}</span></div>
      <div><small>Responsável</small>${isAdmin() ? `<select class="pill" data-act="resp">${team.map(t => `<option value="${t.id}" ${t.id === l.responsavel ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select>` : `<span>${esc(nomeDe(l.responsavel) || '—')}</span>`}</div>
      ${l.maps_url ? `<div><small>Google Maps</small><span><a href="${esc(l.maps_url)}" target="_blank" rel="noopener">Abrir no Maps</a></span></div>` : ''}
      ${l.email ? `<div><small>E-mail</small><span>${esc(l.email)}</span></div>` : ''}
    </div></div>
    ${achados.length ? `<div class="card"><h3>Achados da triagem</h3><ul class="ok" style="display:flex;flex-direction:column;gap:10px;padding:0">${achados.map(a => `<li>${esc(a)}</li>`).join('')}</ul></div>` : ''}
    <div class="card"><h3>Observações</h3><textarea class="in" id="obs" placeholder="Anote o que o lead disse, quando voltar a falar…">${esc(l.observacoes)}</textarea></div>
  </div><div style="display:flex;flex-direction:column;gap:20px">
    <div class="card" id="reg"><h3>Registrar contato</h3>
      <div class="seg" id="canais">${CANAIS.map((c, i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-c="${c}">${c}</button>`).join('')}</div>
      <textarea class="in" id="reg-txt" placeholder="O que aconteceu? Ex.: enviei a mensagem e ele visualizou."></textarea>
      <div class="field"><label>Mover para</label><select class="in" id="reg-etapa">${TODAS.map(e => `<option ${e === sugest ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
      <div class="field"><label>Próximo passo em</label><input class="in" id="reg-prox" type="datetime-local" value="${l.proximo_passo ? new Date(new Date(l.proximo_passo) - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : ''}"></div>
      <div><button class="btn p" data-act="salvar-reg">Salvar e mover</button></div></div>
    <div class="card"><h3>Histórico</h3><div class="tl">${(hist || []).map(ev).join('') || '<span class="muted">Sem registros ainda.</span>'}</div></div>
  </div></div>`;
  app.innerHTML = shell('quadro', html);
  let canal = 'WhatsApp';
  $('#canais').onclick = e => { const b = e.target.closest('button'); if (!b) return; canal = b.dataset.c; document.querySelectorAll('#canais button').forEach(x => x.classList.toggle('on', x === b)); };
  $('#obs').onblur = async e => { if (e.target.value !== l.observacoes) { try { await patchLead(id, { observacoes: e.target.value }); toast('Observações salvas'); } catch (_) {} } };
  app.onclick = async e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    try {
      if (act === 'sair') await sb.auth.signOut();
      else if (act === 'perdido') { await moverEtapa(id, 'Perdido'); toast('Marcado como perdido'); viewLead(id); }
      else if (act === 'etapa') { await moverEtapa(id, a.dataset.e); toast('Movido para ' + a.dataset.e); viewLead(id); }
      else if (act === 'irreg') { e.preventDefault(); $('#reg').scrollIntoView({ behavior: 'smooth' }); $('#reg-txt').focus(); }
      else if (act === 'salvar-reg') {
        const texto = $('#reg-txt').value.trim(), nova = $('#reg-etapa').value, prox = $('#reg-prox').value;
        await patchLead(id, { ultimo_contato: new Date().toISOString(), proximo_passo: prox ? new Date(prox).toISOString() : null });
        await logAtv({ lead_id: id, tipo: 'contato', canal, texto });
        if (nova !== l.etapa) await moverEtapa(id, nova);
        toast('Contato registrado'); viewLead(id);
      }
    } catch (_) {}
  };
  const rs = $('[data-act="resp"]'); if (rs) rs.onchange = async () => { try { await patchLead(id, { responsavel: rs.value }); toast('Responsável alterado'); } catch (_) {} };
}

/* ---------- lista ---------- */
function filtrarLista() {
  const f = S.list, q = norm(f.q);
  return leads.filter(l => (!q || norm(l.nome + l.cidade + l.telefone + l.nicho).includes(q))
    && (!f.etapa || l.etapa === f.etapa) && (!f.resp || l.responsavel === f.resp) && (!f.nicho || l.nicho === f.nicho)
    && (!f.nota || (l.nota || 0) >= parseFloat(f.nota)) && (!f.sosite || !l.site || /instagram|facebook|linktr|wa\.me|whatsapp/.test(l.site)));
}
function viewLeads() {
  const f = S.list, ls = filtrarLista(), pages = Math.max(1, Math.ceil(ls.length / PAGE));
  if (f.page > pages) f.page = pages;
  const pg = ls.slice((f.page - 1) * PAGE, f.page * PAGE);
  const nums = []; for (let p = 1; p <= pages; p++) if (p === 1 || p === pages || Math.abs(p - f.page) <= 1) nums.push(p); else if (nums[nums.length - 1] !== '…') nums.push('…');
  const html = `<div class="head"><div><h1>Leads</h1><p class="sub">${ls.length} leads encontrados</p></div>
    <div class="row"><button class="btn g" data-act="csv">Exportar CSV</button>${isAdmin() ? '<a class="btn s" href="#/importar">Importar</a>' : ''}</div></div>
    <div class="row"><input class="in search" id="q" placeholder="Buscar por nome, cidade ou telefone" value="${esc(f.q)}">
    <select class="pill" data-l="etapa">${selOpts(TODAS, f.etapa, 'Etapa: todas')}</select>
    ${isAdmin() ? `<select class="pill" data-l="resp">${respOpts(f.resp)}</select>` : ''}
    <select class="pill" data-l="nicho">${selOpts(uniq('nicho'), f.nicho, 'Nicho: todos')}</select>
    <select class="pill" data-l="nota"><option value="">Nota: todas</option>${['4','4.5','4.8'].map(n => `<option value="${n}" ${f.nota === n ? 'selected' : ''}>Nota: ${n.replace('.', ',')}+</option>`).join('')}</select>
    <button class="pill" data-act="sosite" style="${f.sosite ? 'background:var(--text);color:var(--bg-page)' : ''}">Só sem site</button></div>
    <div class="tbl"><div class="wrap"><table><thead><tr><th>#</th><th>Nome</th><th>Cidade</th><th>Nicho</th><th>Nota</th><th>Telefone</th><th>Etapa</th><th>Responsável</th><th>Último contato</th></tr></thead><tbody>
    ${pg.map(l => `<tr class="go" data-go="${l.id}"><td class="muted">${l.ordem || ''}</td><td>${esc(l.nome)}</td><td>${esc(l.cidade)}${l.uf ? ' · ' + esc(l.uf) : ''}</td><td>${esc(l.nicho)}</td><td>★ ${fmtNota(l.nota)}</td><td>${esc(l.telefone || '—')}</td><td>${chip(l.etapa)}</td>
      <td><span class="row" style="gap:8px;flex-wrap:nowrap"><span class="av s">${esc(ini(nomeDe(l.responsavel)))}</span>${esc(nomeDe(l.responsavel) || '—')}</span></td><td>${rel(l.ultimo_contato)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">Nenhum lead com esses filtros.</td></tr>'}
    </tbody></table></div><div class="pag"><span>${ls.length ? (f.page - 1) * PAGE + 1 : 0} a ${Math.min(f.page * PAGE, ls.length)} de ${ls.length}</span><span class="row" style="gap:6px">${nums.map(n => n === '…' ? '<span>…</span>' : `<button class="${n === f.page ? 'on' : ''}" data-p="${n}">${n}</button>`).join('')}</span></div></div>`;
  app.innerHTML = shell('leads', html);
  $('#q').oninput = e => { f.q = e.target.value; f.page = 1; const pos = e.target.selectionStart; viewLeads(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); };
  document.querySelectorAll('[data-l]').forEach(s => s.onchange = () => { f[s.dataset.l] = s.value; f.page = 1; viewLeads(); });
  document.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { f.page = +b.dataset.p; viewLeads(); });
  document.querySelectorAll('[data-go]').forEach(r => r.onclick = () => location.hash = '#/lead/' + r.dataset.go);
}

/* ---------- painel ---------- */
async function viewPainel() {
  if (!isAdmin()) { location.hash = '#/quadro'; return; }
  app.innerHTML = shell('painel', '<p class="muted">Carregando painel…</p>');
  const atv = await loadAtividades();
  const p = S.painel, hoje = startOfDay(), semana = startOfWeek();
  const desde = p.periodo === '1' ? hoje : new Date(Date.now() - (+p.periodo) * 864e5);
  const doResp = a => !p.resp || a.user_id === p.resp;
  const lsF = leads.filter(l => !p.resp || l.responsavel === p.resp);
  const per = atv.filter(a => new Date(a.created_at) >= desde && doResp(a));
  const contatos = per.filter(a => a.tipo === 'contato').length;
  const respostas = per.filter(a => a.tipo === 'etapa' && a.para_etapa === 'Respondeu').length;
  const reunioes = per.filter(a => a.tipo === 'etapa' && a.para_etapa === 'Reunião').length;
  const taxa = contatos ? Math.round(respostas / contatos * 100) : 0;
  const semanaTotal = atv.filter(a => a.tipo === 'contato' && new Date(a.created_at) >= semana && doResp(a)).length;
  const alvo = p.resp ? team.find(t => t.id === p.resp) : (team.find(t => t.papel === 'prospector') || me);
  const meus = atv.filter(a => a.user_id === alvo.id);
  const cSem = meus.filter(a => a.tipo === 'contato' && new Date(a.created_at) >= semana).length;
  const cHoje = meus.filter(a => a.tipo === 'contato' && new Date(a.created_at) >= hoje).length;
  const rSem = meus.filter(a => a.tipo === 'etapa' && a.para_etapa === 'Respondeu' && new Date(a.created_at) >= semana).length;
  const mSem = meus.filter(a => a.tipo === 'etapa' && a.para_etapa === 'Reunião' && new Date(a.created_at) >= semana).length;
  const parados = leads.filter(l => l.responsavel === alvo.id && ['Contatado','Respondeu','Reunião','Proposta'].includes(l.etapa) && (!l.ultimo_contato || Date.now() - new Date(l.ultimo_contato) > 3 * 864e5)).length;
  const meta = CFG.META_SEMANAL_CONTATOS || 50, pct = Math.min(100, Math.round(cSem / meta * 100));
  const dias = ['Seg','Ter','Qua','Qui','Sex'].map((d, i) => { const ini_ = new Date(semana); ini_.setDate(ini_.getDate() + i); const fim = new Date(ini_); fim.setDate(fim.getDate() + 1); return [d, atv.filter(a => a.tipo === 'contato' && doResp(a) && new Date(a.created_at) >= ini_ && new Date(a.created_at) < fim).length, ini_.getTime() === hoje.getTime()]; });
  const maxD = Math.max(1, ...dias.map(d => d[1]));
  const fun = ETAPAS.map(e => [e, lsF.filter(l => l.etapa === e).length]);
  const maxF = Math.max(1, ...fun.map(f => f[1]));
  const lead = id => (leads.find(l => l.id === id) || {}).nome || 'um lead';
  const rec = atv.filter(doResp).slice(0, 6);
  const texto = a => a.tipo === 'etapa' ? `${nomeDe(a.user_id) || 'Alguém'} moveu ${lead(a.lead_id)} para ${a.para_etapa}` : a.tipo === 'contato' ? `${nomeDe(a.user_id) || 'Alguém'} registrou ${a.canal} em ${lead(a.lead_id)}` : `Lead importado: ${lead(a.lead_id)}`;
  const html = `<div class="head"><div><h1>Painel</h1><p class="sub">Como a prospecção está andando</p></div>
    <div class="row"><select class="pill" data-pp="resp">${respOpts(p.resp)}</select>${[['1','Hoje'],['7','7 dias'],['30','30 dias']].map(([v, n]) => `<button class="pill" data-per="${v}" style="${p.periodo === v ? 'background:var(--text);color:var(--bg-page)' : ''}">${n}</button>`).join('')}</div></div>
    <div class="kpis"><div class="kpi"><span>Leads no CRM</span><b>${lsF.length}</b><small>${lsF.filter(l => new Date(l.created_at) >= semana).length} novos esta semana</small></div>
    <div class="kpi"><span>Contatos feitos</span><b>${contatos}</b><small>meta semanal ${meta} · ${Math.round(semanaTotal / meta * 100)}%</small></div>
    <div class="kpi"><span>Respostas</span><b>${respostas}</b><small>taxa de resposta ${taxa}%</small></div>
    <div class="kpi"><span>Reuniões marcadas</span><b>${reunioes}</b><small>no período</small></div></div>
    <div class="grid3"><div class="card"><div class="row" style="flex-wrap:nowrap"><div class="av" style="width:40px;height:40px">${esc(ini(alvo.nome))}</div><div><b style="font-size:18px">${esc(alvo.nome)}</b><br><small class="muted">${alvo.papel === 'admin' ? 'Administrador' : 'Prospector'}</small></div></div>
      <div class="big"><b>${cSem}</b><span class="sec" style="padding-bottom:6px">de ${meta} contatos na semana</span></div><div class="bar"><i style="width:${pct}%"></i></div>
      <div class="m"><span>Contatos hoje</span><b>${cHoje}</b></div><div class="m"><span>Respostas na semana</span><b>${rSem}</b></div><div class="m"><span>Reuniões marcadas</span><b>${mSem}</b></div>
      <div class="m"><span>Leads parados há mais de 3 dias</span><b style="color:var(--error)">${parados}</b></div></div>
    <div class="card"><h3>Contatos por dia</h3><div class="chart">${dias.map(([d, n, h]) => `<div class="${h ? 'hoje' : ''}"><b>${n}</b><i style="height:${Math.max(4, n / maxD * 150)}px"></i>${d}</div>`).join('')}</div></div>
    <div class="card"><h3>Funil</h3>${fun.map(([e, n]) => `<div class="fun e-${e}"><span>${e}</span><i style="width:${Math.max(10, n / maxF * 200)}px"></i><b>${n}</b></div>`).join('')}</div></div>
    <div class="card"><h3>Atividade recente</h3>${rec.map(a => `<div class="act"><div class="av s">${esc(ini(nomeDe(a.user_id)))}</div><span>${esc(texto(a))}</span><em>${fmtDT(a.created_at)}</em></div>`).join('') || '<span class="muted">Sem atividade ainda.</span>'}</div>`;
  app.innerHTML = shell('painel', html);
  $('[data-pp="resp"]').onchange = e => { p.resp = e.target.value; viewPainel(); };
  document.querySelectorAll('[data-per]').forEach(b => b.onclick = () => { p.periodo = b.dataset.per; viewPainel(); });
}

/* ---------- importar ---------- */
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const d = first.split(';').length > first.split(',').length ? ';' : ',';
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === d) { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}
const CAMPOS = [['','— ignorar —'],['nome','Nome'],['nicho','Nicho'],['cidade','Cidade'],['uf','Estado (UF)'],['cidade_uf','Cidade / UF'],['telefone','Telefone'],['whatsapp','WhatsApp (link)'],['email','E-mail'],['instagram','Instagram'],['site','Site'],['tipo','Tipo de lead'],['achado','Achado principal'],['nota','Nota no Google'],['avaliacoes','Avaliações'],['endereco','Endereço'],['maps_url','Link no Maps'],['observacoes','Observações'],['etapa','Etapa']];
const SINON = { nome:['nome','empresa','name'], nicho:['nicho','categoria','segmento'], cidade:['cidade'], uf:['uf','estado'], cidade_uf:['cidadeuf'], telefone:['telefone','fone','phone'], whatsapp:['whatsapplink','whatsapp'], email:['email'], instagram:['instagram'], site:['site','siteoficial'], tipo:['tipodelead','tipo'], achado:['achadoprincipal','achado','oqueforobservado'], nota:['nota'], avaliacoes:['avaliacoes'], endereco:['endereco'], maps_url:['linknomaps','maps'], observacoes:['observacoes'], etapa:['statusdocontato','etapa'] };
function autoMap(header) {
  const used = new Set();
  return header.map(h => { const n = norm(h); for (const [campo, syn] of Object.entries(SINON)) if (!used.has(campo) && syn.includes(n)) { used.add(campo); return campo; } return ''; });
}
function nichoPeloNome(n) {
  const t = norm(n);
  if (/clinica|estetica|harmoniza|laser|depil|dra\b|drenagem|botox/.test(t) || /(^|\s)dra?\s/i.test(n)) return 'Clínica de estética';
  if (/cafe|coffee|cafeteria|bebida|distribuidora|emporio|kombucha|energy|energet/.test(t)) return 'Bebidas e cafés';
  return '';
}
function numBR(v) { const s = String(v || '').replace(',', '.').replace(/[^\d.]/g, ''); const n = parseFloat(s); return isNaN(n) ? null : n; }
function construir(rows, map, opts) {
  const out = [], vistos = new Set(); let semNome = 0, repArq = 0, jaExiste = 0;
  const chaves = new Set(leads.map(l => l.chave));
  for (const r of rows) {
    const o = {};
    map.forEach((campo, i) => { if (campo && (r[i] || '').trim() && !o[campo]) o[campo] = r[i].trim(); });
    if (o.cidade_uf) { const [c, u] = o.cidade_uf.split(','); o.cidade = o.cidade || (c || '').trim(); o.uf = o.uf || (u || '').trim(); delete o.cidade_uf; }
    if (!o.nome || /^https?:\/\//i.test(o.nome)) { semNome++; continue; }
    const tel = digits(o.telefone) || digits(o.whatsapp);
    const chave = norm(o.nome) + '|' + tel;
    if (vistos.has(chave)) { repArq++; continue; } vistos.add(chave);
    if (chaves.has(chave)) { jaExiste++; continue; }
    const nicho = o.nicho || opts.nicho || (opts.adivinhar ? nichoPeloNome(o.nome) : '');
    const etapa = TODAS.find(e => norm(e) === norm(o.etapa)) || opts.etapa;
    out.push({ chave, nome: o.nome, nicho, cidade: o.cidade || '', uf: o.uf || '', telefone: o.telefone || '', whatsapp: o.whatsapp || '', email: o.email || '', instagram: o.instagram || '', site: o.site || '', tipo: o.tipo || '', achado: o.achado || '', nota: numBR(o.nota), avaliacoes: numBR(o.avaliacoes) == null ? null : Math.round(numBR(o.avaliacoes)), endereco: o.endereco || '', maps_url: o.maps_url || '', observacoes: o.observacoes || '', origem: opts.origem, etapa, responsavel: opts.resp || null });
  }
  return { novos: out, semNome, repArq, jaExiste };
}
function viewImportar() {
  if (!isAdmin()) { location.hash = '#/quadro'; return; }
  const I = S.imp || (S.imp = { rows: null, header: [], map: [], file: '', resp: (team.find(t => t.papel === 'prospector') || me).id, etapa: 'Novo', nicho: '', adivinhar: true });
  const passo = !I.rows ? 1 : 2;
  const stepper = `<div class="stepper"><span class="${passo > 1 ? 'done' : 'now'}"><s>${passo > 1 ? '✓' : '1'}</s>Arquivo</span><hr><span class="${passo === 2 ? 'now' : ''}"><s>2</s>Colunas e revisão</span></div>`;
  let corpo;
  if (!I.rows) {
    corpo = `<div class="drop"><b style="font-size:18px">Escolha o arquivo CSV da planilha</b><span>No Google Sheets: Arquivo › Fazer download › Valores separados por vírgula (.csv). Serve também o CSV do extrator de leads.</span>
      <input type="file" id="arq" accept=".csv,text/csv" class="hidden"><button class="btn p" data-act="escolher">Escolher arquivo</button></div>`;
  } else {
    const rows = I.rows, opts = { resp: I.resp, etapa: I.etapa, nicho: I.nicho.trim(), adivinhar: I.adivinhar, origem: 'Importação · ' + I.file };
    const r = construir(rows, I.map, opts);
    corpo = `<div class="imp"><div class="card"><div class="row" style="justify-content:space-between"><div><b style="font-size:16px">${esc(I.file)}</b><br><small class="muted">${rows.length} linhas lidas</small></div><button class="btn g" data-act="trocar">Trocar arquivo</button></div>
      <table class="map" style="width:100%;border-collapse:collapse"><thead><tr><th class="muted" style="text-align:left;font-size:11px;letter-spacing:.06em;font-weight:600">COLUNA DA PLANILHA</th><th class="muted" style="text-align:left;font-size:11px;letter-spacing:.06em;font-weight:600">CAMPO NO CRM</th><th class="muted" style="text-align:left;font-size:11px;letter-spacing:.06em;font-weight:600">EXEMPLO</th></tr></thead><tbody>
      ${I.header.map((h, i) => `<tr><td><b>${esc(h)}</b></td><td><select data-m="${i}">${CAMPOS.map(([k, n]) => `<option value="${k}" ${I.map[i] === k ? 'selected' : ''}>${n}</option>`).join('')}</select></td><td class="muted">${esc((rows[0] || [])[i] || '')}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h3>Resumo da importação</h3>
      <div class="m"><span>Linhas lidas</span><b>${rows.length}</b></div><div class="m"><span>Leads novos</span><b style="color:var(--success)">${r.novos.length}</b></div>
      <div class="m"><span>Já existem (ignorados)</span><b>${r.jaExiste}</b></div><div class="m"><span>Repetidos no arquivo</span><b>${r.repArq}</b></div><div class="m"><span>Sem nome (ignorados)</span><b>${r.semNome}</b></div><hr style="border:0;border-top:1px solid var(--border)">
      <div class="field"><label>Responsável pelos novos leads</label><select class="in" data-i="resp">${team.map(t => `<option value="${t.id}" ${t.id === I.resp ? 'selected' : ''}>${esc(t.nome)}</option>`).join('')}</select></div>
      <div class="field"><label>Etapa inicial</label><select class="in" data-i="etapa">${TODAS.map(e => `<option ${e === I.etapa ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
      <div class="field"><label>Nicho (se a planilha não tiver)</label><input class="in" data-i="nicho" value="${esc(I.nicho)}" placeholder="Ex.: Clínica de estética"></div>
      <label class="row" style="gap:8px;font-size:14px"><input type="checkbox" data-i="adivinhar" ${I.adivinhar ? 'checked' : ''}> Adivinhar o nicho pelo nome quando faltar</label>
      <button class="cta" data-act="importar" ${r.novos.length ? '' : 'disabled'}>Importar ${r.novos.length} leads <i>↗</i></button></div></div>`;
  }
  app.innerHTML = shell('importar', `<div class="head"><div><h1>Importar leads</h1><p class="sub">Traga leads de um CSV. Leads que já existem são ignorados.</p></div></div>${stepper}${corpo}`);
  const arq = $('#arq');
  if (arq) arq.onchange = async () => {
    const f = arq.files[0]; if (!f) return;
    const rows = parseCSV(await f.text());
    if (rows.length < 2) { toast('Arquivo vazio ou ilegível'); return; }
    I.header = rows[0]; I.rows = rows.slice(1); I.map = autoMap(rows[0]); I.file = f.name; viewImportar();
  };
  document.querySelectorAll('[data-m]').forEach(s => s.onchange = () => { I.map[+s.dataset.m] = s.value; viewImportar(); });
  document.querySelectorAll('[data-i]').forEach(s => { const ev = s.type === 'checkbox' ? 'onchange' : (s.tagName === 'INPUT' ? 'onblur' : 'onchange'); s[ev] = () => { I[s.dataset.i] = s.type === 'checkbox' ? s.checked : s.value; viewImportar(); }; });
}
async function executarImport() {
  const I = S.imp, opts = { resp: I.resp, etapa: I.etapa, nicho: I.nicho.trim(), adivinhar: I.adivinhar, origem: 'Importação · ' + I.file };
  const { novos } = construir(I.rows, I.map, opts);
  const base = leads.reduce((m, l) => Math.max(m, l.ordem || 0), 0);
  novos.forEach((n, i) => { n.ordem = base + i + 1; });
  let ok = 0;
  for (let i = 0; i < novos.length; i += 200) {
    const { error } = await sb.from('leads').upsert(novos.slice(i, i + 200), { onConflict: 'chave', ignoreDuplicates: true });
    if (error) { toast('Erro na importação: ' + error.message); break; }
    ok += Math.min(200, novos.length - i);
  }
  S.imp = null;
  await loadAll();
  toast(ok + ' leads importados');
  location.hash = '#/leads';
}

/* ---------- roteador ---------- */
const app = $('#app');
async function render() {
  if (!sb) return;
  if (!session) { viewLogin(); return; }
  if (S.recovery) { viewNovaSenha(); return; }
  if (!loaded) {
    app.innerHTML = '<div class="loading">Carregando…</div>';
    try { await loadAll(); } catch (e) { app.innerHTML = `<div class="loading">Erro ao carregar: ${esc(e.message)}</div>`; return; }
    if (!me) { app.innerHTML = '<div class="loading">Seu usuário ainda não tem perfil. Fale com o Daniel.</div>'; return; }
  }
  const h = (location.hash || '#/quadro').replace(/^#\/?/, '');
  const [rota, arg] = h.split('/');
  app.onclick = acaoGlobal;
  if (rota === 'lead' && arg) return viewLead(arg);
  if (rota === 'leads') return viewLeads();
  if (rota === 'painel') return viewPainel();
  if (rota === 'importar') return viewImportar();
  return viewQuadro();
}
async function acaoGlobal(e) {
  const a = e.target.closest('[data-act]'); if (!a) return;
  const act = a.dataset.act;
  if (act === 'sair') { await sb.auth.signOut(); }
  else if (act === 'perdidos') { S.board.perdidos = !S.board.perdidos; viewQuadro(); }
  else if (act === 'mais') { S.board.more[a.dataset.e] = (S.board.more[a.dataset.e] || 40) + 40; viewQuadro(); }
  else if (act === 'sosite') { S.list.sosite = !S.list.sosite; S.list.page = 1; viewLeads(); }
  else if (act === 'csv') {
    const ls = filtrarLista();
    const rows = [['Nome','Nicho','Cidade','UF','Telefone','Instagram','Site','Nota','Avaliações','Etapa','Responsável','Último contato']].concat(ls.map(l => [l.nome, l.nicho, l.cidade, l.uf, l.telefone, l.instagram, l.site, fmtNota(l.nota), l.avaliacoes, l.etapa, nomeDe(l.responsavel), l.ultimo_contato ? new Date(l.ultimo_contato).toLocaleDateString('pt-BR') : '']));
    const url = URL.createObjectURL(new Blob([csvOut(rows)], { type: 'text/csv;charset=utf-8' }));
    const el = document.createElement('a'); el.href = url; el.download = 'leads-reelo.csv'; el.click(); URL.revokeObjectURL(url);
  }
  else if (act === 'escolher') $('#arq').click();
  else if (act === 'trocar') { S.imp = null; viewImportar(); }
  else if (act === 'importar') { a.disabled = true; await executarImport(); }
}
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset && t.dataset.f !== undefined) { S.board[t.dataset.f] = t.value; viewQuadro(); }
});

function init() {
  if (!CFG.SUPABASE_URL || /COLE_AQUI/.test(CFG.SUPABASE_URL) || !CFG.SUPABASE_ANON_KEY || /COLE_AQUI/.test(CFG.SUPABASE_ANON_KEY)) {
    app.innerHTML = '<div class="loading" style="text-align:center;padding:24px">CRM ainda sem conexão.<br>Preencha SUPABASE_URL e SUPABASE_ANON_KEY em config.js.</div>'; return;
  }
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  sb.auth.onAuthStateChange((ev, s) => {
    const mudou = (s && s.user && s.user.id) !== (session && session.user && session.user.id);
    session = s;
    if (ev === 'PASSWORD_RECOVERY') { S.recovery = true; render(); return; }
    if (mudou) { loaded = false; me = null; leads = []; atividades = null; S.imp = null; render(); }
  });
  sb.auth.getSession().then(({ data }) => { if (!session) { session = data.session; render(); } });
  window.addEventListener('hashchange', render);
}
init();
})();
