import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc, collection, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const fb = getFirestore(initializeApp(firebaseConfig));

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = k => { const [a, b, c] = k.split('-').map(Number); return new Date(a, b - 1, c); };
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const nice = k => { const d = parse(k); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; };
const day = k => WD[parse(k).getDay()] + '요일';
const today = new Date(); today.setHours(0, 0, 0, 0);
const TK = key(today);
const newId = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

// 이 폰에만 남는 메모: 내가 만든 모임, 모임별 내 투표 번호, 내 이름
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

let tab = 'make', view = new Date(today.getFullYear(), today.getMonth(), 1);
let draft = { title: '', dates: [] };
let M = null, votes = [], unsub = null;
let me = { name: LS.get('moim-name', ''), picks: {} };
let busy = false;

const linkOf = id => location.origin + location.pathname + '?m=' + id;

function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2000); }

async function share(text, url) {
  try { if (navigator.share) { await navigator.share({ title: '언제 모여?', text, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text + (url ? '\n' + url : '')); toast('복사했어요! 단톡방에 붙여 넣어 주세요'); } catch (e) { toast('복사가 안 돼요. 링크를 길게 눌러 복사해 주세요'); }
}

function renderMine() {
  const list = LS.get('moim-mine', []);
  $('#mine').hidden = !list.length;
  $('#mineList').innerHTML = list.slice(0, 8).map(m => '<button class="mrow" data-id="' + esc(m.id) + '"><span>' + esc(m.title) + '</span><small>결과 보기 ›</small></button>').join('');
}

function renderCal() {
  $('#mon').textContent = view.getFullYear() + '년 ' + (view.getMonth() + 1) + '월';
  $('#prev').disabled = view <= new Date(today.getFullYear(), today.getMonth(), 1);
  const first = view.getDay(), n = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  let h = WD.map(w => '<div class="wk">' + w + '</div>').join('');
  for (let i = 0; i < first; i++) h += '<div></div>';
  for (let i = 1; i <= n; i++) {
    const d = new Date(view.getFullYear(), view.getMonth(), i), k = key(d), w = d.getDay(), on = draft.dates.includes(k);
    const cls = ['d', w === 0 ? 'sun' : '', w === 6 ? 'sat' : '', on ? 'pick' : '', k === TK ? 'today' : ''].join(' ');
    h += '<button class="' + cls + '" data-k="' + k + '"' + (d < today ? ' disabled' : '') + ' aria-pressed="' + on + '">' + i + '</button>';
  }
  $('#cal').innerHTML = h;
  const ds = [...draft.dates].sort();
  $('#chips').innerHTML = ds.map(k => '<span class="chip">' + nice(k) + ' ' + WD[parse(k).getDay()] + '</span>').join('');
  $('#hint').textContent = ds.length ? '후보 ' + ds.length + '개 골랐어요 · 다시 누르면 빠져요' : '후보 날짜를 콕콕 눌러 주세요';
  renderMine();
}

function renderShare() {
  $('#shTitle').textContent = M.title + ' 준비 완료!';
  $('#shSub').textContent = '후보 날짜 ' + M.dates.length + '개 · 링크를 단톡방에 보내 주세요';
  $('#shLink').textContent = linkOf(M.id);
}

function renderVote() {
  $('#vTitle').textContent = M.title;
  $('#name').value = me.name;
  $('#rows').innerHTML = M.dates.map(k =>
    '<div class="row"><div class="date"><b>' + nice(k) + '</b><small>' + day(k) + '</small></div><div class="opts">' +
    [['o', '○', '돼요'], ['m', '△', '애매해요'], ['x', '×', '안 돼요']].map(([v, s, t]) =>
      '<button class="o' + (me.picks[k] === v ? ' on' : '') + '" data-k="' + k + '" data-v="' + v + '" aria-label="' + nice(k) + ' ' + t + '" aria-pressed="' + (me.picks[k] === v) + '">' + s + '</button>').join('') +
    '</div></div>').join('');
}

function ranked() {
  return M.dates.map(k => {
    const o = votes.filter(v => v.picks?.[k] === 'o'), m = votes.filter(v => v.picks?.[k] === 'm'), x = votes.filter(v => v.picks?.[k] !== 'o' && v.picks?.[k] !== 'm');
    return { k, o, m, x, score: o.length * 2 + m.length };
  }).sort((a, b) => b.score - a.score || a.k.localeCompare(b.k));
}

function renderRes() {
  const N = votes.length, list = ranked(), b = list[0];
  const star = '<svg viewBox="0 0 110 110" aria-hidden="true"><circle cx="55" cy="55" r="40" fill="#ffc93c"/><circle cx="55" cy="55" r="26" fill="#fff" opacity=".35"/></svg>';
  $('#best').innerHTML = star + (N && b ?
    '<small>' + esc(M.title) + ' · 가장 좋은 날</small><h2>' + nice(b.k) + ' ' + WD[parse(b.k).getDay()] + '</h2><p>' + N + '명 중 ' + b.o.length + '명 돼요' + (b.m.length ? ' · ' + b.m.length + '명 애매' : '') + '</p>' :
    '<small>' + esc(M.title) + '</small><h2>아직 몰라요</h2><p>첫 번째로 날짜를 골라 주세요</p>');
  $('#rank').innerHTML = N ? list.map(r =>
    '<div class="rk"><div class="rkh"><b>' + nice(r.k) + ' ' + WD[parse(r.k).getDay()] + '</b><span>○ ' + r.o.length + ' · △ ' + r.m.length + '</span></div>' +
    '<div class="bar"><i style="width:' + (r.o.length / N * 100) + '%;background:var(--mi)"></i><i style="width:' + (r.m.length / N * 100) + '%;background:var(--ye)"></i></div>' +
    '<div class="who">' + [...r.o.map(v => ['o', v]), ...r.m.map(v => ['m', v]), ...r.x.map(v => ['x', v])].map(([c, v]) => '<span class="w-' + c + '">' + esc(v.name) + '</span>').join('') + '</div></div>').join('')
    : '<p class="empty">아직 아무도 고르지 않았어요</p>';
}

function renderGo() {
  const g = $('#go');
  if (tab === 'make') { g.textContent = busy ? '만드는 중…' : '모임 만들기'; g.disabled = busy || !(draft.title.trim() && draft.dates.length); }
  else if (tab === 'share') { g.textContent = '나도 날짜 고르러 가기'; g.disabled = false; }
  else if (tab === 'vote') { g.textContent = busy ? '저장하는 중…' : '다 골랐어요'; g.disabled = busy || !(me.name.trim() && M.dates.every(k => me.picks[k])); }
  else { g.textContent = '단톡방에 결과 알리기'; g.disabled = !votes.length; }
}

function go(t) {
  if ((t === 'vote' || t === 'res' || t === 'share') && !M) { toast('먼저 모임을 만들거나 링크로 들어와 주세요'); t = 'make'; }
  tab = t;
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + t));
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.t === t || (t === 'share' && b.dataset.t === 'make')));
  if (t === 'make') renderCal(); if (t === 'share') renderShare(); if (t === 'vote') renderVote(); if (t === 'res') renderRes();
  renderGo(); window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function openMeet(id, then) {
  $('#load').hidden = false;
  const timer = setTimeout(() => { $('#load').textContent = '인터넷이 느려요. 잠시만 기다려 주세요…'; }, 8000);
  try {
    const s = await getDoc(doc(fb, 'meets', id));
    if (!s.exists()) { toast('모임을 찾을 수 없어요. 링크를 확인해 주세요'); history.replaceState(null, '', location.pathname); go('make'); return; }
    M = { id, ...s.data() };
    const mine = LS.get('moim-vote-' + id, null);
    me = { name: mine?.name || LS.get('moim-name', ''), picks: { ...(mine?.picks || {}) } };
    if (unsub) unsub();
    unsub = onSnapshot(collection(fb, 'meets', id, 'votes'), snap => {
      votes = snap.docs.map(d => d.data()).filter(v => v && v.name);
      if (tab === 'res') renderRes(); renderGo();
    }, () => toast('결과를 불러오지 못했어요'));
    history.replaceState(null, '', '?m=' + id);
    go(then || (mine ? 'res' : 'vote'));
  } catch (e) { toast('불러오지 못했어요. 인터넷을 확인해 주세요'); go('make'); }
  finally { clearTimeout(timer); $('#load').hidden = true; $('#load').textContent = '모임을 불러오는 중이에요…'; }
}

// ── 버튼 연결 ──
$('#title').addEventListener('input', e => { draft.title = e.target.value; renderGo(); });
$('#prev').onclick = () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); renderCal(); };
$('#next').onclick = () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); renderCal(); };
$('#cal').addEventListener('click', e => {
  const b = e.target.closest('.d'); if (!b || b.disabled) return; const k = b.dataset.k;
  if (!draft.dates.includes(k) && draft.dates.length >= 31) { toast('후보 날짜는 31개까지예요'); return; }
  draft.dates = draft.dates.includes(k) ? draft.dates.filter(x => x !== k) : [...draft.dates, k]; renderCal(); renderGo();
});
$('#mineList').addEventListener('click', e => { const b = e.target.closest('.mrow'); if (b) openMeet(b.dataset.id, 'res'); });
$('#name').addEventListener('input', e => { me.name = e.target.value; renderGo(); });
$('#rows').addEventListener('click', e => { const b = e.target.closest('.o'); if (!b) return; me.picks[b.dataset.k] = b.dataset.v; renderVote(); renderGo(); });
document.querySelectorAll('.tab').forEach(b => b.onclick = () => go(b.dataset.t));
$('#copy').onclick = async () => { try { await navigator.clipboard.writeText(linkOf(M.id)); toast('링크를 복사했어요'); } catch (e) { toast('링크를 길게 눌러 복사해 주세요'); } };
$('#kakao').onclick = () => share('[' + M.title + '] 되는 날짜를 골라 주세요!', linkOf(M.id));
$('#again').onclick = () => go('vote');
$('#reset').onclick = () => { draft = { title: '', dates: [] }; $('#title').value = ''; M = null; if (unsub) { unsub(); unsub = null; } votes = []; history.replaceState(null, '', location.pathname); go('make'); };

$('#go').onclick = async () => {
  if (busy) return;
  if (tab === 'make') {
    busy = true; renderGo();
    const id = newId(8), data = { title: draft.title.trim(), dates: [...draft.dates].sort(), created: serverTimestamp() };
    try {
      await setDoc(doc(fb, 'meets', id), data);
      const mine = LS.get('moim-mine', []); mine.unshift({ id, title: data.title }); LS.set('moim-mine', mine.slice(0, 20));
      busy = false; await openMeet(id, 'share');
    } catch (e) { busy = false; renderGo(); toast('저장하지 못했어요. 인터넷을 확인해 주세요'); }
  } else if (tab === 'share') go('vote');
  else if (tab === 'vote') {
    busy = true; renderGo();
    const name = me.name.trim(), prev = LS.get('moim-vote-' + M.id, null), vid = prev?.vid || newId(10);
    try {
      await setDoc(doc(fb, 'meets', M.id, 'votes', vid), { name, picks: { ...me.picks }, at: serverTimestamp() });
      LS.set('moim-vote-' + M.id, { vid, name, picks: me.picks }); LS.set('moim-name', name);
      busy = false; toast(name + '님 날짜를 저장했어요'); go('res');
    } catch (e) { busy = false; renderGo(); toast('저장하지 못했어요. 다시 눌러 주세요'); }
  } else {
    const b = ranked()[0];
    share('[' + M.title + '] 지금까지 ' + votes.length + '명이 골랐어요.\n가장 좋은 날: ' + nice(b.k) + ' ' + WD[parse(b.k).getDay()] + ' (' + b.o.length + '명 돼요)', linkOf(M.id));
  }
};

const startId = new URLSearchParams(location.search).get('m');
if (startId && /^[a-z0-9]{4,20}$/.test(startId)) openMeet(startId); else go('make');
