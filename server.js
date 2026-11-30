// Máfia em Família — servidor sem dependências (só Node.js).
// Rodar: node server.js   (porta = variável PORT ou 3000)
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, 'public', 'index.html');

/* ---------------- cartas ---------------- */
const ROLES = {
  bodyguard: { n: 'Guarda-costas', t: 'cidade' }, doctor: { n: 'Médico', t: 'cidade' },
  investigator: { n: 'Detetive', t: 'cidade' }, mayor: { n: 'Prefeito', t: 'cidade' },
  veteran: { n: 'Veterano', t: 'cidade' }, vigilante: { n: 'Vigilante', t: 'cidade' },
  citizen: { n: 'Cidadão', t: 'cidade' }, godfather: { n: 'Chefão da Máfia', t: 'mafia' },
  mafioso: { n: 'Mafioso', t: 'mafia' }, escort: { n: 'Acompanhante', t: 'mafia' },
  blackmailer: { n: 'Chantageador', t: 'mafia' }, framer: { n: 'Conspirador', t: 'mafia' },
  janitor: { n: 'Zelador', t: 'mafia' }, amnesiac: { n: 'Louco', t: 'neutro' },
  jester: { n: 'Bobo da Corte', t: 'neutro' }, serialkiller: { n: 'Serial Killer', t: 'neutro' },
  survivor: { n: 'Sobrevivente', t: 'neutro' },
};
const ORDER = ['doctor','investigator','bodyguard','vigilante','mayor','veteran','citizen','godfather','mafioso','escort','framer','blackmailer','janitor','jester','survivor','serialkiller','amnesiac'];
const USES = { bodyguard: { vests: 1 }, doctor: { selfheal: 1 }, veteran: { alerts: 3 }, vigilante: { bullets: 2 }, janitor: { cleans: 2 }, survivor: { vests: 3 } };
const TEAM = r => (ROLES[r] ? ROLES[r].t : 'neutro');
const RN = r => (ROLES[r] ? ROLES[r].n : '?');
const initUses = r => JSON.parse(JSON.stringify(USES[r] || {}));

/* ---------------- motor do jogo (opera sobre H = sala atual) ---------------- */
let H = null;
const fresh = host => ({ host, phase: 'lobby', round: 0, narrator: false, names: {}, joinOrder: [], counts: {}, autoDeck: true, discuss: 180, voteAt: 0, nightSec: 60, nightEnd: 0,
  order: [], role: {}, orig: {}, alive: {}, uses: {}, notes: {}, mayor: null, cleaned: {}, vigGuilt: [], jesterPick: null, jesterWon: [],
  blackmailed: [], acts: {}, votes: {}, announce: [], log: [], winner: null, winners: [], deck: null, bots: [], mem: {}, chat: [], claims: [] });
const nm = id => (H && H.names[id]) || 'Alguém';
const aliveIds = () => H.order.filter(id => H.alive[id]);
function addNote(id, x) { const a = H.notes[id] = H.notes[id] || []; if (!a.some(n => n.r === H.round && n.x === x)) a.push({ r: H.round, x }); if (a.length > 24) a.splice(0, a.length - 24); }
const players = () => H.joinOrder.filter(id => H.names[id] && !(H.narrator && id === H.host));
function suggest(n) {
  const m = Math.max(1, Math.floor((n + 2) / 4)), ne = n >= 11 ? 3 : n >= 9 ? 2 : n >= 7 ? 1 : 0, t = n - m - ne;
  const c = {}; const add = r => (c[r] = (c[r] || 0) + 1);
  ['godfather','mafioso','escort','framer','blackmailer','janitor'].slice(0, m).forEach(add);
  ['jester','survivor','serialkiller'].slice(0, ne).forEach(add);
  const sp = Math.min(6, Math.max(t > 0 ? 1 : 0, t - Math.floor(t / 3)));
  ['doctor','investigator','bodyguard','vigilante','mayor','veteran'].slice(0, sp).forEach(add);
  for (let i = sp; i < t; i++) add('citizen');
  return c;
}
function required() { const r = aliveIds(); if (H.jesterPick && H.jesterPick.voters.some(v => H.alive[v])) r.push(H.jesterPick.jid); return r; }
function mafiaTeam() { return H.order.filter(id => TEAM(H.role[id]) === 'mafia').map(id => ({ id, name: nm(id), role: RN(H.role[id]), rk: H.role[id], alive: !!H.alive[id], pick: H.phase === 'night' && H.acts[id] && H.acts[id].t ? nm(H.acts[id].t) : null })); }

function publicState(online) {
  const ph = H.phase, req = ph === 'night' ? required() : [];
  return { phase: ph, round: H.round, hostId: H.host,
    lobby: ph === 'lobby' ? H.joinOrder.filter(id => H.names[id]).map(id => ({ id, name: H.names[id], on: online.has(id) || isBot(id), bot: isBot(id) })) : [],
    chat: ph === 'day' ? H.chat : [],
    players: H.order.map(id => { const dead = !H.alive[id], show = ph === 'end' || (dead && !H.cleaned[id]);
      return { id, name: nm(id), bot: isBot(id), alive: !dead, role: show ? RN(H.role[id]) : null, rk: show ? H.role[id] : null, team: show ? TEAM(H.role[id]) : null, cleaned: dead && !!H.cleaned[id] && ph !== 'end',
        mayor: H.mayor === id, bm: ph === 'day' && H.blackmailed.includes(id), win: ph === 'end' && H.winners.includes(id), orig: ph === 'end' && H.orig[id] !== H.role[id] ? RN(H.orig[id]) : null }; }),
    deck: H.deck, done: req.filter(id => H.acts[id]), need: req.length, votes: ph === 'day' ? H.votes : {}, voteAt: ph === 'day' ? H.voteAt : 0, nightEnd: ph === 'night' ? H.nightEnd : 0, discuss: H.discuss,
    announce: H.announce, log: H.log.slice(-40), winner: H.winner, jester: ph === 'night' && H.jesterPick ? H.jesterPick : null };
}
function secretOf(id) { return { role: H.role[id], uses: H.uses[id] || {}, notes: H.notes[id] || [], team: TEAM(H.role[id]) === 'mafia' ? mafiaTeam() : null }; }
function hostInfo(online) {
  const req = H.phase === 'night' ? required() : [], al = H.phase === 'day' ? aliveIds() : [];
  return { counts: H.counts, narrator: H.narrator, discuss: H.discuss, nightSec: H.nightSec, autoDeck: H.autoDeck, n: H.phase === 'lobby' ? players().length : H.order.length,
    hostJoined: !!H.names[H.host], missing: req.filter(id => !H.acts[id]).map(nm), ready: req.filter(id => H.acts[id]).length, need: req.length,
    voted: al.filter(id => H.votes[id]).length, aliveN: al.length,
    lobby: H.joinOrder.filter(id => H.names[id]).map(id => ({ id, name: H.names[id], on: online.has(id) || isBot(id), bot: isBot(id) })) };
}

function startGame() {
  const ids = players(), bag = [];
  ORDER.forEach(r => { for (let i = 0; i < (H.counts[r] || 0); i++) bag.push(r); });
  for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  Object.assign(H, { phase: 'night', round: 1, order: ids, role: {}, orig: {}, alive: {}, uses: {}, notes: {}, mayor: null, cleaned: {}, vigGuilt: [], jesterPick: null, jesterWon: [],
    blackmailed: [], acts: {}, votes: {}, winner: null, winners: [], deck: { ...H.counts },
    announce: ['As cartas foram distribuídas. Olhe a sua em segredo… A primeira noite cai sobre a cidade.'], log: ['A partida começou com ' + ids.length + ' jogadores.'] });
  ids.forEach((id, i) => { H.role[id] = bag[i]; H.orig[id] = bag[i]; H.alive[id] = true; H.uses[id] = initUses(bag[i]); });
  H.nightEnd = H.nightSec ? Date.now() + H.nightSec * 1000 : 0;
  H.mem = {}; ids.filter(isBot).forEach(id => { H.mem[id] = { sus: {}, known: {}, fresh: [] }; }); H.chat = [];
}
function promote() {
  const has = r => aliveIds().find(id => H.role[id] === r);
  if (!has('godfather')) { const m = has('mafioso'); if (m) { H.role[m] = 'godfather'; addNote(m, 'O Chefão caiu. Você foi promovido(a) a Chefão da Máfia!'); } }
  if (!has('godfather') && !has('mafioso')) { const s = aliveIds().find(id => ['escort','framer','blackmailer','janitor'].includes(H.role[id])); if (s) { H.role[s] = 'mafioso'; addNote(s, 'Sem Chefão nem Mafioso: você foi promovido(a) a Mafioso!'); } }
}
function checkWin() {
  const al = aliveIds(), T = id => TEAM(H.role[id]);
  const maf = al.filter(id => T(id) === 'mafia').length, sks = al.filter(id => H.role[id] === 'serialkiller');
  let w = null;
  if (!al.length) w = { x: 'Ninguém sobreviveu… a cidade virou cidade-fantasma.', f: null };
  else if (sks.length && al.length - sks.length <= 1) w = { x: 'O Serial Killer venceu!', f: 'sk' };
  else if (!sks.length && maf === 0) w = { x: 'A Cidade venceu! A Máfia foi eliminada.', f: 'cidade' };
  else if (!sks.length && maf >= al.length - maf) w = { x: 'A Máfia venceu! Agora ela manda na cidade.', f: 'mafia' };
  if (!w) return false;
  H.winners = H.order.filter(id => (w.f === 'sk' ? sks.includes(id) : w.f && T(id) === w.f) || (H.role[id] === 'survivor' && H.alive[id]) || H.jesterWon.includes(id));
  H.phase = 'end'; H.winner = w.x; H.announce = H.announce.concat([w.x]); H.log.push('Fim: ' + w.x); return true;
}
function resolveNight() {
  if (H.phase !== 'night') return;
  const A = H.acts, R = H.role, U = id => (H.uses[id] = H.uses[id] || {}), pub = [], dead = {}, pre = {};
  const kill = (id, cause) => { if (H.alive[id] && !dead[id]) dead[id] = cause; };
  H.vigGuilt.forEach(v => { if (H.alive[v]) { kill(v, 'Morreu de culpa por ter matado um inocente.'); pre[v] = 1; } }); H.vigGuilt = [];
  if (H.jesterPick) { const t = A[H.jesterPick.jid] && A[H.jesterPick.jid].t; if (t && H.jesterPick.voters.includes(t) && H.alive[t]) { kill(t, 'Foi assombrado(a) pelo Bobo da Corte.'); pre[t] = 1; } H.jesterPick = null; }
  const ids = aliveIds().filter(id => !pre[id]);
  const tgt = id => { const a = A[id]; return a && a.t && H.alive[a.t] && !pre[a.t] ? a.t : null; };
  const yes = id => A[id] && A[id].c === 1;
  const alert = {}, vest = {}, blocked = {}, visits = [], skRe = {}, attacks = [];
  ids.forEach(id => { const r = R[id];
    if (r === 'veteran' && yes(id) && U(id).alerts > 0) { U(id).alerts--; alert[id] = 1; addNote(id, 'Você passou a noite em alerta.'); }
    if (r === 'survivor' && yes(id) && U(id).vests > 0) { U(id).vests--; vest[id] = 1; addNote(id, 'Você vestiu um colete esta noite.'); } });
  ids.filter(id => R[id] === 'escort').forEach(e => { const t = tgt(e); if (!t || t === e) return; visits.push([e, t]);
    if (R[t] === 'veteran') return; if (R[t] === 'serialkiller') { skRe[t] = e; return; } blocked[t] = 1; });
  Object.keys(blocked).forEach(id => addNote(id, 'Alguém te distraiu esta noite. Sua habilidade não funcionou.'));
  const can = id => ids.includes(id) && !blocked[id];
  const gf = ids.find(id => R[id] === 'godfather'), mf = ids.find(id => R[id] === 'mafioso');
  let mt = (gf && tgt(gf)) || (mf && tgt(mf)); if (mt && TEAM(R[mt]) === 'mafia') mt = null;
  let mk = null; if (mt) { if (mf && can(mf)) mk = mf; else if (gf && can(gf)) mk = gf; }
  if (mk) { attacks.push({ by: mk, t: mt, k: 'mafia' }); visits.push([mk, mt]); if (mk === gf && mf) addNote(gf, 'O Mafioso foi impedido: você mesmo executou o alvo.'); }
  ids.forEach(id => { const r = R[id];
    if (r === 'serialkiller') { const t = skRe[id] || tgt(id); if (t && t !== id) { attacks.push({ by: id, t, k: 'sk' }); visits.push([id, t]); } return; }
    const t = tgt(id); if (!t || !can(id) || t === id) return;
    if (r === 'vigilante' && U(id).bullets > 0) { U(id).bullets--; attacks.push({ by: id, t, k: 'vig' }); visits.push([id, t]); }
    if (['doctor','bodyguard','investigator','blackmailer','framer','janitor'].includes(r)) visits.push([id, t]); });
  visits.forEach(([f, t]) => { if (alert[t] && f !== t) { kill(f, 'Foi baleado(a) pelo Veterano em alerta.'); addNote(t, 'Alguém te visitou e você atirou!'); } });
  const heal = {}, guard = {};
  ids.forEach(id => { const r = R[id], t = tgt(id); if (!t || !can(id)) return;
    if (r === 'doctor') { if (t === id) { if (U(id).selfheal > 0) { U(id).selfheal--; heal[t] = id; } } else heal[t] = id; }
    if (r === 'bodyguard') { if (t === id) { if (U(id).vests > 0) { U(id).vests--; vest[id] = 1; addNote(id, 'Você usou seu colete esta noite.'); } } else guard[t] = id; } });
  if (H.mayor) delete heal[H.mayor];
  const immune = id => R[id] === 'godfather' || R[id] === 'serialkiller' || alert[id] || vest[id];
  const CAUSE = { mafia: 'Foi morto(a) pela Máfia.', vig: 'Foi baleado(a) pelo Vigilante.', sk: 'Foi atacado(a) pelo Serial Killer.' };
  attacks.forEach(a => { const t = a.t; if (dead[t] || (dead[a.by] && a.k !== 'mafia')) return;
    if (immune(t)) { addNote(t, 'Alguém tentou te matar esta noite, mas você sobreviveu!'); return; }
    const bg = guard[t];
    if (bg && !dead[bg]) { kill(bg, 'Morreu protegendo alguém.'); kill(a.by, 'Foi morto(a) por um Guarda-costas.'); addNote(t, 'Alguém tentou te matar, mas um Guarda-costas te salvou!'); delete guard[t]; return; }
    if (heal[t]) { addNote(t, 'Você foi atacado(a), mas um Médico salvou sua vida!'); addNote(heal[t], 'Seu paciente foi atacado e você salvou a vida dele!'); return; }
    kill(t, CAUSE[a.k]); if (a.k === 'vig' && TEAM(R[t]) === 'cidade' && !dead[a.by]) H.vigGuilt.push(a.by); });
  const framed = {}, bm = [];
  ids.forEach(id => { const r = R[id], t = tgt(id); if (!t || !can(id) || t === id) return; if (r === 'framer') framed[t] = 1; if (r === 'blackmailer' && !dead[t]) bm.push(t); });
  const bad = t => framed[t] || (R[t] !== 'godfather' && TEAM(R[t]) === 'mafia') || R[t] === 'jester' || R[t] === 'serialkiller';
  ids.forEach(id => { if (R[id] !== 'investigator' || !can(id)) return; const t = tgt(id); if (t && t !== id) { addNote(id, `Investigação: ${nm(t)} é uma ${bad(t) ? 'MÁ' : 'BOA'} pessoa.`); if (H.mem[id]) { H.mem[id].known[t] = bad(t) ? 'bad' : 'good'; H.mem[id].fresh.push(t); } } });
  ids.forEach(id => { if (R[id] !== 'janitor' || !can(id)) return; const t = tgt(id); if (t && dead[t] && U(id).cleans > 0) { U(id).cleans--; H.cleaned[t] = 1; addNote(id, `Você limpou o corpo de ${nm(t)}. A carta era: ${RN(R[t])}.`); } });
  ids.forEach(id => { if (R[id] !== 'amnesiac' || !can(id) || dead[id]) return; const t = A[id] && A[id].t;
    if (t && H.alive[t] === false && R[t] && R[t] !== 'amnesiac') { const nr = R[t]; R[id] = nr; H.uses[id] = initUses(nr); addNote(id, `Você se lembrou! Você era: ${RN(nr)}.`); pub.push(`O Louco se lembrou de quem era: ${RN(nr)}!`); } });
  bm.forEach(t => addNote(t, 'Você foi chantageado(a)! Hoje NÃO pode falar, só votar. Se for acusado(a), só pode dizer "Eu fui chantageado".'));
  const died = H.order.filter(id => dead[id]);
  died.forEach(id => { H.alive[id] = false; addNote(id, 'Você morreu. Pode assistir, mas não conte nada!'); });
  const lines = died.map(id => `${nm(id)} foi encontrado(a) morto(a). ${dead[id]} ${H.cleaned[id] ? 'O corpo foi limpo: ninguém sabe qual era a carta.' : 'Era: ' + RN(R[id]) + '.'}`);
  if (!lines.length) lines.push('Amanheceu e… ninguém morreu esta noite!');
  H.blackmailed = bm;
  H.announce = lines.concat(pub, bm.length ? [`${bm.map(nm).join(', ')} foi chantageado(a) e não pode falar hoje.`] : []);
  H.log.push(`Noite ${H.round}: ` + H.announce.join(' '));
  H.phase = 'day'; H.chat = []; H.acts = {}; H.votes = {}; H.voteAt = Date.now() + (H.discuss || 0) * 1000;
  promote(); checkWin();
}
function endDay() {
  if (H.phase !== 'day') return;
  const al = aliveIds(), w = {}; let skip = 0;
  al.forEach(id => { const v = H.votes[id]; if (!v) return; const k = H.mayor === id ? 3 : 1; if (v === 'skip') skip += k; else if (H.alive[v]) w[v] = (w[v] || 0) + k; });
  const arr = Object.entries(w).sort((a, b) => b[1] - a[1]), pub = [];
  const ly = arr.length && arr[0][1] > skip && (!arr[1] || arr[0][1] > arr[1][1]) ? arr[0][0] : null;
  H.round++;
  if (ly) { const good = TEAM(H.role[ly]) === 'cidade'; Object.values(H.mem || {}).forEach(m => al.forEach(v => { if (H.votes[v] === ly) m.sus[v] = (m.sus[v] || 0) + (good ? 1.5 : -1.5); })); H.alive[ly] = false; pub.push(`A cidade linchou ${nm(ly)}. Era: ${RN(H.role[ly])}.`);
    if (H.role[ly] === 'jester') { H.jesterWon.push(ly); const w = `O Bobo da Corte (${nm(ly)}) VENCEU! Ele queria ser linchado e vocês caíram na dele.`;
      H.log.push(`Dia ${H.round - 1}: ` + pub.join(' ')); H.phase = 'end'; H.winner = w; H.winners = [ly]; H.announce = pub.concat([w]); H.log.push('Fim: ' + w); H.votes = {}; return; } }
  else pub.push(arr.length || skip ? 'Empate (ou maioria em "ninguém"): ninguém foi linchado hoje.' : 'Ninguém votou. Ninguém foi linchado hoje.');
  H.log.push(`Dia ${H.round - 1}: ` + pub.join(' '));
  H.phase = 'night'; H.acts = {}; H.votes = {}; H.blackmailed = []; H.nightEnd = H.nightSec ? Date.now() + H.nightSec * 1000 : 0;
  H.announce = pub.concat(['A noite cai sobre a cidade…']);
  promote(); checkWin();
}

/* ---------------- bots ---------------- */
const BOT_NAMES = ['Tio Beto','Vó Cida','Dona Neide','Primo Juca','Tia Lurdes','Seu Valdir','Kaká','Zeca','Marlene','Bia','Dudu','Nando','Cris','Tonho','Rosinha','Léo'];
const isBot = id => typeof id === 'string' && id.startsWith('bot');
const pick = a => a[Math.floor(Math.random() * a.length)];
const chance = p => Math.random() < p;
function addBot() {
  const used = new Set(Object.values(H.names)); const name = BOT_NAMES.find(n => !used.has(n)) || 'Bot ' + (H.bots.length + 1);
  const id = 'bot' + Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, 'x').padEnd(8, 'x');
  H.names[id] = name; H.joinOrder.push(id); H.bots.push(id);
}
function botNight(id) {
  const R = H.role, r = R[id], u = H.uses[id] || {}, m = H.mem[id] || { sus: {}, known: {} };
  const alive = aliveIds(), others = alive.filter(x => x !== id), non = others.filter(x => TEAM(R[x]) !== 'mafia');
  const top = list => { let best = null, bs = -1e9; list.forEach(x => { const sc = (m.sus[x] || 0) + (m.known[x] === 'bad' ? 5 : 0) + Math.random(); if (sc > bs) { bs = sc; best = x; } }); return best; };
  if (H.jesterPick && H.jesterPick.jid === id) return { t: pick(H.jesterPick.voters.filter(v => H.alive[v])) || null, c: 0 };
  switch (r) {
    case 'godfather': case 'mafioso': return { t: pick(H.mayor && non.includes(H.mayor) && chance(.6) ? [H.mayor] : non) || null, c: 0 };
    case 'janitor': { const boss = ['godfather', 'mafioso'].map(k => alive.find(x => R[x] === k)).find(x => x && H.acts[x] && H.acts[x].t); return { t: u.cleans > 0 ? (boss ? H.acts[boss].t : pick(non)) : null, c: 0 }; }
    case 'escort': case 'framer': return { t: pick(non) || null, c: 0 };
    case 'blackmailer': return { t: pick(non) || null, c: 0 };
    case 'serialkiller': return { t: pick(others) || null, c: 0 };
    case 'doctor': { const pool = others.filter(x => x !== H.mayor && m.known[x] !== 'bad'); return { t: u.selfheal > 0 && chance(.2) ? id : pick(pool) || null, c: 0 }; }
    case 'bodyguard': return { t: H.mayor && H.mayor !== id && chance(.6) ? H.mayor : pick(others.filter(x => m.known[x] !== 'bad')) || null, c: 0 };
    case 'investigator': { const pool = others.filter(x => !m.known[x]); return { t: pick(pool.length ? pool : others) || null, c: 0 }; }
    case 'vigilante': { if (!(u.bullets > 0) || H.round < 2) return { t: null, c: 0 }; const t = top(others); return { t: t && ((m.sus[t] || 0) >= 2.5 || m.known[t] === 'bad') ? t : null, c: 0 }; }
    case 'veteran': return { t: null, c: u.alerts > 0 && chance(.35) ? 1 : 0 };
    case 'survivor': return { t: null, c: u.vests > 0 && chance(.45) ? 1 : 0 };
    case 'amnesiac': { const dead = H.order.filter(x => !H.alive[x] && H.role[x] !== 'amnesiac'); return { t: dead.length && chance(.6) ? pick(dead) : null, c: 0 }; }
    default: return { t: null, c: 0 };
  }
}
function botTalk(id) {
  if (H.blackmailed.includes(id)) return '…(chantageado, não pode falar)';
  const R = H.role, r = R[id], m = H.mem[id], alive = aliveIds(), others = alive.filter(x => x !== id);
  const non = others.filter(x => TEAM(R[x]) !== 'mafia');
  if (r === 'investigator' && m.fresh.length) { const t = m.fresh.pop(); m.fresh = []; if (H.alive[t] && (m.known[t] === 'bad' || chance(.5))) { H.claims.push({ by: id, t, bad: m.known[t] === 'bad' }); return `Sou o Detetive! Investiguei ${nm(t)}: é uma ${m.known[t] === 'bad' ? 'MÁ' : 'BOA'} pessoa.`; } }
  if (TEAM(r) === 'mafia' && H.round >= 2 && chance(.2) && non.length) { const t = pick(non); H.claims.push({ by: id, t, bad: true }); return `Sou o Detetive! Investiguei ${nm(t)}: é uma MÁ pessoa. Confiem em mim!`; }
  if (r === 'jester' && chance(.5)) return pick(['Fui eu! Eu sou da Máfia! Me linchem!', 'Hmm… talvez eu seja culpado, quem sabe?', 'Votem em mim, eu mereço!']);
  let best = null, bs = 0; others.forEach(x => { const sc = (m.sus[x] || 0) + (m.known[x] === 'bad' ? 5 : 0); if (TEAM(r) === 'mafia' && TEAM(R[x]) === 'mafia') return; if (sc > bs) { bs = sc; best = x; } });
  if (best && chance(.75)) return pick([`Tô muito desconfiado(a) de ${nm(best)}…`, `${nm(best)}, explica esse seu voto aí!`, `Meu voto vai em ${nm(best)}.`]);
  const t = pick(TEAM(r) === 'mafia' ? non : others), said = new Set(H.chat.map(c => c.x));
  const fresh = l => l.filter(x => !said.has(x));
  return pick(fresh(['Eu sou inocente, juro!', 'Alguém viu alguma coisa estranha ontem?', t ? `${nm(t)} tá quieto(a) demais…` : 'Hmm…', 'Ainda não sei em quem votar.', t ? `Não confio em ${nm(t)}.` : 'Vamos com calma.', 'Quem morreu essa noite tinha inimigos…', 'Tô de olho em todo mundo aqui.', t ? `${nm(t)}, o que você fez ontem à noite?` : 'Silêncio suspeito…', 'Eu durmo cedo, não vi nada!', 'A Máfia tá entre nós, cuidado.', t ? `Alguém mais acha ${nm(t)} estranho(a)?` : 'Hmm…']).concat([])) || 'Hmm…';
}
function botVote(id) {
  const R = H.role, r = R[id], m = H.mem[id], alive = aliveIds(), others = alive.filter(x => x !== id), tally = {};
  Object.values(H.votes).forEach(v => { if (v !== 'skip') tally[v] = (tally[v] || 0) + 1; });
  if (r === 'jester') return chance(.5) ? 'skip' : pick(others);
  if (TEAM(r) === 'mafia') {
    const non = others.filter(x => TEAM(R[x]) !== 'mafia');
    const accuser = H.claims.find(c => c.bad && TEAM(R[c.t]) === 'mafia' && H.alive[c.by]);
    if (accuser && non.includes(accuser.by) && chance(.6)) return accuser.by;
    const lead = non.filter(x => tally[x]).sort((a, b) => tally[b] - tally[a])[0];
    return lead && chance(.7) ? lead : pick(non) || 'skip';
  }
  const score = x => { let s = (m.sus[x] || 0) + 0.8 * (tally[x] || 0) + Math.random();
    if (m.known[x] === 'bad') s += 8; if (m.known[x] === 'good') s -= 8;
    H.claims.forEach(c => { if (c.by === id) return; const trust = m.known[c.by] === 'bad' ? -1 : 0.7; if (c.t === x) s += trust * (c.bad ? 3 : -2); });
    if (x === H.mayor) s -= 3; return s; };
  let best = null, bs = -1e9; others.forEach(x => { const s = score(x); if (s > bs) { bs = s; best = x; } });
  return bs < 1.2 && chance(.45) ? 'skip' : best || 'skip';
}
function botsOnDay() { H.claims = []; }
function scheduleBots(room) {
  H = room.H; const key = H.phase + H.round; if (room.botKey === key) return; room.botKey = key;
  (room.timers || []).forEach(clearTimeout); room.timers = [];
  if (H.phase === 'night' && H.nightEnd) room.timers.push(setTimeout(() => { H = room.H; if (H.phase + H.round !== key) return; resolveNight(); scheduleBots(room); broadcast(room); }, Math.max(0, H.nightEnd - Date.now()) + 500));
  if (!H.bots || !H.bots.length || (H.phase !== 'night' && H.phase !== 'day')) return;
  const live = fn => () => { H = room.H; if (H.phase + H.round !== key) return; fn(); broadcast(room); };
  if (H.phase === 'night') {
    required().filter(isBot).forEach((id, i) => room.timers.push(setTimeout(live(() => { H.acts[id] = botNight(id); maybeAuto(room); }), 1500 + Math.random() * 2500 + i * 500)));
  } else {
    botsOnDay();
    aliveIds().filter(isBot).forEach((id, i) => room.timers.push(setTimeout(live(() => { const x = botTalk(id); if (x) H.chat.push({ id, name: nm(id), x }); }), 2000 + i * 2200 + Math.random() * 1500)));
    const wait = Math.max(0, H.voteAt - Date.now());
    aliveIds().filter(isBot).forEach((id, i) => room.timers.push(setTimeout(live(() => { if (!H.votes[id] && Date.now() >= H.voteAt - 3000) { H.votes[id] = botVote(id); maybeEndDay(room); } }), wait + 2500 + i * 1800 + Math.random() * 1200)));
  }
}
function maybeEndDay(room) {
  H = room.H; if (H.phase !== 'day' || !H.bots.length) return;
  if (aliveIds().every(id => H.votes[id])) { clearTimeout(room.endT); const key = H.phase + H.round;
    room.endT = setTimeout(() => { H = room.H; if (H.phase + H.round === key && aliveIds().every(id => H.votes[id])) { endDay(); scheduleBots(room); broadcast(room); } }, 3000); }
}

/* ---------------- salas ---------------- */
const rooms = {}; // code -> { H, conns: Map(pid -> Set(res)), touched, autoT }
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const newCode = () => { let c; do { c = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join(''); } while (rooms[c]); return c; };
const okId = s => typeof s === 'string' && /^[a-z0-9]{6,24}$/.test(s);
const okName = s => (typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 18) : '');

function onlineOf(room) { return new Set([...room.conns.keys()].filter(p => room.conns.get(p).size)); }
function viewFor(room, pid, online) {
  return { ok: true, me: pid, serverNow: Date.now(), pub: publicState(online),
    sec: H.phase !== 'lobby' && H.order.includes(pid) ? secretOf(pid) : null,
    host: pid === H.host ? hostInfo(online) : null };
}
function broadcast(room) {
  H = room.H;
  if (H.phase === 'lobby' && H.autoDeck !== false) { const n = players().length; H.counts = n >= 4 ? suggest(n) : {}; }
  const online = onlineOf(room);
  for (const [pid, set] of room.conns) { if (!set.size) continue; const s = 'data: ' + JSON.stringify(viewFor(room, pid, online)) + '\n\n'; for (const res of set) res.write(s); }
  H = null;
}
function maybeAuto(room) {
  H = room.H; if (H.phase !== 'night') return;
  const r = required();
  if (r.length && r.every(id => H.acts[id])) {
    clearTimeout(room.autoT);
    room.autoT = setTimeout(() => { H = room.H; if (H.phase === 'night' && required().every(id => H.acts[id])) { resolveNight(); scheduleBots(room); broadcast(room); } }, 1500);
  }
}

function handle(body) {
  const { t, pid } = body;
  if (t === 'create') { if (!okId(pid)) return { err: 'id' }; const code = newCode(); const room = rooms[code] = { H: fresh(pid), conns: new Map(), touched: Date.now() };
    const name = okName(body.name); if (name) { room.H.names[pid] = name; room.H.joinOrder.push(pid); } return { room: code }; }
  const room = rooms[String(body.room || '').toUpperCase()];
  if (!room) return { err: 'nosala' };
  if (!okId(pid)) return { err: 'id' };
  room.touched = Date.now(); H = room.H;
  const isHost = pid === H.host, nk = H.phase === 'night', dy = H.phase === 'day';
  switch (t) {
    case 'join': { const name = okName(body.name); if (!name) return { err: 'nome' };
      if (H.phase === 'lobby') { H.names[pid] = name; if (!H.joinOrder.includes(pid)) H.joinOrder.push(pid); } break; }
    case 'leave': if (H.phase === 'lobby') { delete H.names[pid]; H.joinOrder = H.joinOrder.filter(x => x !== pid); } break;
    case 'act': if (nk && required().includes(pid)) { const tg = typeof body.target === 'string' && H.order.includes(body.target) ? body.target : null; H.acts[pid] = { t: tg, c: body.c === 1 ? 1 : 0 }; } break;
    case 'vote': if (dy && H.alive[pid] && Date.now() >= H.voteAt - 3000) { const v = body.target === 'skip' ? 'skip' : (H.order.includes(body.target) && H.alive[body.target] ? body.target : null); if (v) H.votes[pid] = v; } break;
    case 'say': {
      if (!dy || !H.alive[pid] || H.blackmailed.includes(pid)) break;
      const x = typeof body.x === 'string' ? body.x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200) : '';
      if (!x) break;
      H.chat.push({ id: pid, name: nm(pid), x }); if (H.chat.length > 80) H.chat.splice(0, H.chat.length - 80);
      const low = x.toLowerCase(), key = H.phase + H.round;
      const named = aliveIds().filter(id => id !== pid && low.includes(nm(id).toLowerCase()));
      named.forEach(t => Object.entries(H.mem || {}).forEach(([b, m]) => { if (b !== t && H.alive[b]) m.sus[t] = (m.sus[t] || 0) + 0.6; }));
      named.filter(isBot).slice(0, 2).forEach((b, i) => { if (H.blackmailed.includes(b)) return;
        (room.timers = room.timers || []).push(setTimeout(() => { H = room.H; if (H.phase + H.round !== key || !H.alive[b]) return;
          const acc = nm(pid);
          H.chat.push({ id: b, name: nm(b), x: pick([`Eu?! Sou inocente, ${acc}!`, `Por que eu, ${acc}? Tá querendo desviar a atenção?`, `Calma, ${acc}… eu tô do lado da cidade.`, `Estranho você me acusar assim, ${acc}…`]) });
          if (TEAM(H.role[b]) !== 'mafia' || chance(.5)) { const m = H.mem[b]; if (m) m.sus[pid] = (m.sus[pid] || 0) + 0.8; }
          broadcast(room); }, 1800 + i * 1500 + Math.random() * 1500)); });
      break;
    }
    case 'reveal': if (dy && H.alive[pid] && H.role[pid] === 'mayor' && H.mayor !== pid) { H.mayor = pid; const m = `${nm(pid)} se revelou PREFEITO! O voto dele(a) agora vale 3.`; H.announce = H.announce.concat([m]); H.log.push(`Dia ${H.round}: ${m}`); } break;
    default: {
      if (!isHost) return { err: 'host' };
      const lob = H.phase === 'lobby';
      if (t === 'narr' && lob) H.narrator = !body.on;
      else if (t === 'kick' && lob) { delete H.names[body.id]; H.joinOrder = H.joinOrder.filter(x => x !== body.id); H.bots = H.bots.filter(x => x !== body.id); }
      else if (t === 'cnt' && lob && ROLES[body.r]) { H.autoDeck = false; H.counts[body.r] = Math.max(0, Math.min(20, (H.counts[body.r] || 0) + (body.d > 0 ? 1 : -1))); }
      else if (t === 'addbot' && lob) { if (H.joinOrder.filter(id => H.names[id]).length < 16) addBot(); }
      else if (t === 'fillbots' && lob) { const goal = Math.max(4, Math.min(16, Number(body.n) || 7)); while (players().length < goal) addBot(); }
      else if (t === 'auto' && lob) H.autoDeck = true;
      else if (t === 'manual' && lob) H.autoDeck = false;
      else if (t === 'disc' && lob) H.discuss = [0, 30, 60, 120, 180, 300, 600].includes(body.v) ? body.v : 180;
      else if (t === 'nsec' && lob) H.nightSec = [0, 30, 60, 90, 120].includes(body.v) ? body.v : 60;
      else if (t === 'start' && lob) { const n = players().length, sum = ORDER.reduce((a, r) => a + (H.counts[r] || 0), 0), maf = ORDER.filter(r => TEAM(r) === 'mafia').reduce((a, r) => a + (H.counts[r] || 0), 0);
        if (n >= 4 && sum === n && maf >= 1 && maf < n / 2) startGame(); else return { err: 'cartas' }; }
      else if (t === 'dawn' && nk) resolveNight();
      else if (t === 'endday' && dy) endDay();
      else if (t === 'more' && dy) H.voteAt = Math.max(H.voteAt, Date.now()) + 60000;
      else if (t === 'open' && dy) H.voteAt = Date.now();
      else if (t === 'again') { const k = { names: H.names, joinOrder: H.joinOrder, counts: H.counts, narrator: H.narrator, discuss: H.discuss, nightSec: H.nightSec, autoDeck: H.autoDeck, bots: H.bots }; room.H = Object.assign(fresh(H.host), k); }
      else return { err: 'acao' };
    }
  }
  maybeAuto(room); maybeEndDay(room); scheduleBots(room); broadcast(room);
  return { ok: true };
}

/* ---------------- http ---------------- */
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return fs.createReadStream(INDEX).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/events') {
    const code = String(url.searchParams.get('room') || '').toUpperCase(), pid = url.searchParams.get('pid');
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const room = rooms[code];
    if (!room || !okId(pid)) { res.write('data: ' + JSON.stringify({ err: 'nosala' }) + '\n\n'); return res.end(); }
    if (!room.conns.has(pid)) room.conns.set(pid, new Set());
    room.conns.get(pid).add(res); room.touched = Date.now();
    broadcast(room);
    const ka = setInterval(() => res.write(': ka\n\n'), 20000);
    req.on('close', () => { clearInterval(ka); const s = room.conns.get(pid); if (s) s.delete(res); broadcast(room); });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api') {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 5000) req.destroy(); });
    req.on('end', () => {
      let out;
      try { out = handle(JSON.parse(data || '{}')); } catch (e) { console.error(e); out = { err: 'erro' }; }
      H = null;
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
    });
    return;
  }
  const im = url.pathname.match(/^\/img\/(card-[a-z]+\.jpg)$/);
  if (req.method === 'GET' && im) {
    const f = path.join(__dirname, 'public', 'img', im[1]);
    if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' }); return fs.createReadStream(f).pipe(res); }
  }
  if (url.pathname === '/health') { res.writeHead(200); return res.end('ok'); }
  res.writeHead(404); res.end('Não encontrado');
});
// salas paradas há mais de 12 horas são apagadas
setInterval(() => { const lim = Date.now() - 12 * 3600e3; for (const c in rooms) if (rooms[c].touched < lim) delete rooms[c]; }, 3600e3);
server.listen(PORT, () => console.log('Máfia rodando na porta ' + PORT));
