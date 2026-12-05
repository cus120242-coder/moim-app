import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const fb = getFirestore(app);
const auth = getAuth(app);

// 보이지 않는 열쇠(익명 로그인): 이 폰에서 만든 모임을 알아보는 데 씀
let uid = null;
const ready = new Promise(res => {
  onAuthStateChanged(auth, u => { if (u) { uid = u.uid; res(uid); if (M) renderAll(); } });
  signInAnonymously(auth).catch(() => res(null));
});
const isHost = () => !!(M && uid && M.owner === uid);

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = k => { const [a, b, c] = k.split('-').map(Number); return new Date(a, b - 1, c); };
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const nice = k => { const d = parse(k); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; };
const full = k => nice(k) + ' ' + WD[parse(k).getDay()];
const day = k => WD[parse(k).getDay()] + '요일';
const today = new Date(); today.setHours(0, 0, 0, 0);
const TK = key(today);
const newId = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

// 이 폰에만 남는 메모: 내 모임 목록, 모임별 내 투표, 내 이름
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const mineList = () => LS.get('moim-mine', []);
function rememberMine(id, title) { const l = mineList().filter(m => m.id !== id); l.unshift({ id, title }); LS.set('moim-mine', l.slice(0, 30)); }
function forgetMine(id) { LS.set('moim-mine', mineList().filter(m => m.id !== id)); }

let tab = 'make', view = new Date(today.getFullYear(), today.getMonth(), 1);
let draft = { title: '', dates: [] }, editing = false;
let M = null, votes = [], unsubV = null, unsubM = null;
let me = { name: LS.get('moim-name', ''), picks: {} };
let busy = false;

const linkOf = id => location.origin + location.pathname + '?m=' + id;

function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2200); }

// 확인 창 (예/아니오)
function ask(title, text, yes, danger) {
  return new Promise(res => {
    $('#dlgT').textContent = title; $('#dlgP').textContent = text;
    const y = $('#dlgYes'); y.textContent = yes; y.className = danger ? 'danger' : '';
    $('#dlg').hidden = false; y.focus();
    const done = v => { $('#dlg').hidden = true; $('#dlgYes').onclick = $('#dlgNo').onclick = null; res(v); };
    y.onclick = () => done(true); $('#dlgNo').onclick = () => done(false);
  });
}

async function share(text, url) {
  try { if (navigator.share) { await navigator.share({ title: '언제 모여?', text, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text + (url ? '\n' + url : '')); toast('복사했어요! 단톡방에 붙여 넣어 주세요'); } catch (e) { toast('복사가 안 돼요. 링크를 길게 눌러 복사해 주세요'); }
}

function renderMine() {
  const list = mineList();
  $('#mine').hidden = !list.length || editing;
  $('#mineList').innerHTML = list.slice(0, 10).map(m =>
    '<div class="mrow"><button class="open" data-id="' + esc(m.id) + '"><span>' + esc(m.title) + '</span><small>결과 보기 ›</small></button>' +
    '<button class="x" data-x="' + esc(m.id) + '" aria-label="' + esc(m.title) + ' 목록에서 빼기">×</button></div>').join('');
}

function renderCal() {
  $('#editNote').hidden = !editing;
  $('#mon').textContent = view.getFullYear() + '년 ' + (view.getMonth() + 1) + '월';
  $('#prev').disabled = view <= new Date(today.getFullYear(), today.getMonth(), 1);
  const first = view.getDay(), n = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  let h = WD.map(w => '<div class="wk">' + w + '</div>').join('');
  for (let i = 0; i < first; i++) h += '<div></div>';
  for (let i = 1; i <= n; i++) {
    const d = new Date(view.getFullYear(), view.getMonth(), i), k = key(d), w = d.getDay(), on = draft.dates.includes(k);
    const cls = ['d', w === 0 ? 'sun' : '', w === 6 ? 'sat' : '', on ? 'pick' : '', k === TK ? 'today' : ''].join(' ');
    h += '<button class="' + cls + '" data-k="' + k + '"' + (d < today && !on ? ' disabled' : '') + ' aria-pressed="' + on + '">' + i + '</button>';
  }
  $('#cal').innerHTML = h;
  const ds = [...draft.dates].sort();
  $('#chips').innerHTML = ds.map(k => '<span class="chip">' + full(k) + '</span>').join('');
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
  const note = $('#voteNote');
  if (M.fixed) { note.hidden = false; note.textContent = full(M.fixed) + '로 확정됐어요!'; }
  else if (M.closed) { note.hidden = false; note.textContent = '날짜 고르기가 마감됐어요'; }
  else note.hidden = true;
  $('#name').value = me.name;
  $('#name').disabled = !!M.closed;
  const chk = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  $('#rows').innerHTML = M.dates.map(k => {
    const on = me.picks[k] === 'o';
    return '<button class="pk' + (on ? ' on' : '') + '" data-k="' + k + '"' + (M.closed ? ' disabled' : '') + ' aria-pressed="' + on + '" aria-label="' + full(k) + (on ? ' 돼요' : ' 안 돼요') + '">' +
      '<span class="date"><b>' + nice(k) + '</b><small>' + day(k) + (on ? ' · 돼요' : '') + '</small></span><span class="ck">' + chk + '</span></button>';
  }).join('');
}

function ranked() {
  return M.dates.map(k => {
    const o = votes.filter(v => v.picks?.[k] === 'o'), x = votes.filter(v => v.picks?.[k] !== 'o');
    return { k, o, x, score: o.length };
  }).sort((a, b) => b.score - a.score || a.k.localeCompare(b.k));
}

function renderRes() {
  const N = votes.length, list = ranked(), host = isHost();
  const fx = M.fixed && M.dates.includes(M.fixed) ? list.find(r => r.k === M.fixed) : null;
  const b = fx || list[0];
  const star = '<svg viewBox="0 0 110 110" aria-hidden="true"><circle cx="55" cy="55" r="40" fill="#ffc93c"/><circle cx="55" cy="55" r="26" fill="#fff" opacity=".35"/></svg>';
  $('#best').innerHTML = star + (fx ?
    '<small>' + esc(M.title) + ' · 날짜 확정!</small><h2>' + full(fx.k) + '</h2><p>' + (N ? N + '명 중 ' + fx.o.length + '명 돼요' : '모임장이 정했어요') + '</p>' :
    N && b ?
    '<small>' + esc(M.title) + ' · 가장 좋은 날' + (M.closed ? ' · 마감' : '') + '</small><h2>' + full(b.k) + '</h2><p>' + N + '명 중 ' + b.o.length + '명 돼요</p>' :
    '<small>' + esc(M.title) + '</small><h2>아직 몰라요</h2><p>첫 번째로 날짜를 골라 주세요</p>');
  $('#rank').innerHTML = (N || host) ? list.map(r =>
    '<div class="rk' + (M.fixed === r.k ? ' done' : '') + '"><div class="rkh"><b>' + full(r.k) + (M.fixed === r.k ? '<span class="badge">확정</span>' : '') + '</b><span>' + r.o.length + '명 돼요</span></div>' +
    (N ? '<div class="bar"><i style="width:' + (r.o.length / N * 100) + '%;background:var(--mi)"></i></div>' +
    '<div class="who">' + [...r.o.map(v => ['o', v]), ...r.x.map(v => ['x', v])].map(([c, v]) => '<span class="w-' + c + '">' + esc(v.name) + '</span>').join('') + '</div>' : '') +
    (host ? '<button class="fix" data-fix="' + r.k + '">' + (M.fixed === r.k ? '확정 풀기' : '이날로 확정') + '</button>' : '') +
    '</div>').join('')
    : '<p class="empty">아직 아무도 고르지 않았어요</p>';
  $('#again').hidden = !!M.closed;
  $('#host').hidden = !host;
  $('#hClose').textContent = M.closed ? '마감 풀기' : '날짜 고르기 마감';
}

function renderGo() {
  const g = $('#go');
  if (tab === 'make') {
    g.textContent = busy ? (editing ? '저장하는 중…' : '만드는 중…') : (editing ? '고친 내용 저장' : '모임 만들기');
    g.disabled = busy || !(draft.title.trim() && draft.dates.length);
  }
  else if (tab === 'share') { g.textContent = '나도 날짜 고르러 가기'; g.disabled = false; }
  else if (tab === 'vote') {
    if (M.closed) { g.textContent = '결과 보기'; g.disabled = false; }
    else { g.textContent = busy ? '저장하는 중…' : '다 골랐어요'; g.disabled = busy || !me.name.trim(); }
  }
  else { g.textContent = '단톡방에 결과 알리기'; g.disabled = !votes.length && !M.fixed; }
}

function renderAll() { if (tab === 'vote') renderVote(); if (tab === 'res') renderRes(); if (tab === 'share') renderShare(); renderGo(); }

function go(t) {
  if ((t === 'vote' || t === 'res' || t === 'share') && !M) { toast('먼저 모임을 만들거나 링크로 들어와 주세요'); t = 'make'; }
  if (t !== 'make' && editing) { editing = false; draft = { title: '', dates: [] }; $('#title').value = ''; }
  tab = t;
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + t));
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.t === t || (t === 'share' && b.dataset.t === 'make')));
  if (t === 'make') renderCal(); if (t === 'share') renderShare(); if (t === 'vote') renderVote(); if (t === 'res') renderRes();
  renderGo(); window.scrollTo({ top: 0, behavior: 'smooth' });
}

function closeMeet() {
  if (unsubV) { unsubV(); unsubV = null; } if (unsubM) { unsubM(); unsubM = null; }
  M = null; votes = []; history.replaceState(null, '', location.pathname);
}

async function openMeet(id, then) {
  $('#load').hidden = false;
  const timer = setTimeout(() => { $('#load').textContent = '인터넷이 느려요. 잠시만 기다려 주세요…'; }, 8000);
  try {
    const s = await getDoc(doc(fb, 'meets', id));
    if (!s.exists()) {
      toast('모임을 찾을 수 없어요. 지워졌거나 링크가 틀렸어요');
      forgetMine(id); closeMeet(); go('make'); return;
    }
    closeMeet();
    M = { id, ...s.data() };
    const mine = LS.get('moim-vote-' + id, null);
    me = { name: mine?.name || LS.get('moim-name', ''), picks: Object.fromEntries(Object.entries(mine?.picks || {}).filter(([, v]) => v === 'o')) };
    unsubV = onSnapshot(collection(fb, 'meets', id, 'votes'), snap => {
      votes = snap.docs.map(d => d.data()).filter(v => v && v.name);
      if (tab === 'res') renderRes(); renderGo();
    }, () => toast('결과를 불러오지 못했어요'));
    unsubM = onSnapshot(doc(fb, 'meets', id), snap => {
      if (!M || M.id !== id) return;
      if (!snap.exists()) { toast('모임장이 이 모임을 지웠어요'); forgetMine(id); closeMeet(); go('make'); return; }
      M = { id, ...snap.data() }; renderAll();
    }, () => {});
    history.replaceState(null, '', '?m=' + id);
    go(then || (mine || M.closed || M.fixed ? 'res' : 'vote'));
  } catch (e) { toast('불러오지 못했어요. 인터넷을 확인해 주세요'); go('make'); }
  finally { clearTimeout(timer); $('#load').hidden = true; $('#load').textContent = '모임을 불러오는 중이에요…'; }
}

// ── 모임장 기능 ──
async function hostUpdate(data, okMsg) {
  try { await updateDoc(doc(fb, 'meets', M.id), data); if (okMsg) toast(okMsg); return true; }
  catch (e) { toast('바꾸지 못했어요. 모임을 만든 폰에서만 할 수 있어요'); return false; }
}

$('#rank').addEventListener('click', async e => {
  const b = e.target.closest('.fix'); if (!b || !isHost()) return;
  const k = b.dataset.fix;
  if (M.fixed === k) { await hostUpdate({ fixed: null }, '확정을 풀었어요'); return; }
  if (await ask(full(k) + '로 확정할까요?', '친구들 화면에도 확정된 날짜가 크게 보여요. 날짜 고르기도 함께 마감돼요.', '확정하기'))
    await hostUpdate({ fixed: k, closed: true }, full(k) + '로 확정했어요!');
});
$('#hClose').onclick = async () => {
  if (!isHost()) return;
  if (M.closed) await hostUpdate({ closed: false, fixed: null }, '다시 날짜를 고를 수 있어요');
  else if (await ask('날짜 고르기를 마감할까요?', '마감하면 친구들이 더 이상 날짜를 고르거나 고칠 수 없어요. 나중에 다시 풀 수 있어요.', '마감하기'))
    await hostUpdate({ closed: true }, '마감했어요');
};
$('#hEdit').onclick = () => {
  if (!isHost()) return;
  editing = true; draft = { title: M.title, dates: [...M.dates] }; $('#title').value = M.title;
  const f = parse([...M.dates].sort()[0]), s = f >= today ? f : today; view = new Date(s.getFullYear(), s.getMonth(), 1);
  tab = 'make';
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-make'));
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.t === 'make'));
  renderCal(); renderGo(); window.scrollTo({ top: 0, behavior: 'smooth' });
};
$('#editCancel').onclick = () => { editing = false; draft = { title: '', dates: [] }; $('#title').value = ''; go('res'); };
$('#hDel').onclick = async () => {
  if (!isHost()) return;
  if (!await ask('모임을 지울까요?', '"' + M.title + '" 모임과 친구들이 고른 날짜가 모두 지워져요. 되돌릴 수 없어요.', '지우기', true)) return;
  const id = M.id;
  try {
    const vs = await getDocs(collection(fb, 'meets', id, 'votes'));
    for (const d of vs.docs) await deleteDoc(d.ref);
    if (unsubM) { unsubM(); unsubM = null; }
    await deleteDoc(doc(fb, 'meets', id));
    forgetMine(id); LS.del('moim-vote-' + id); closeMeet(); toast('모임을 지웠어요'); go('make');
  } catch (e) { toast('지우지 못했어요. 인터넷을 확인해 주세요'); }
};

// ── 버튼 연결 ──
$('#title').addEventListener('input', e => { draft.title = e.target.value; renderGo(); });
$('#prev').onclick = () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); renderCal(); };
$('#next').onclick = () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); renderCal(); };
$('#cal').addEventListener('click', e => {
  const b = e.target.closest('.d'); if (!b || b.disabled) return; const k = b.dataset.k;
  if (!draft.dates.includes(k) && draft.dates.length >= 31) { toast('후보 날짜는 31개까지예요'); return; }
  draft.dates = draft.dates.includes(k) ? draft.dates.filter(x => x !== k) : [...draft.dates, k]; renderCal(); renderGo();
});
$('#mineList').addEventListener('click', async e => {
  const x = e.target.closest('.x');
  if (x) {
    const m = mineList().find(i => i.id === x.dataset.x);
    if (await ask('목록에서 뺄까요?', '"' + (m?.title || '') + '" 모임이 이 폰의 목록에서만 빠져요. 모임은 지워지지 않아요.', '빼기')) { forgetMine(x.dataset.x); renderMine(); }
    return;
  }
  const b = e.target.closest('.open'); if (b) openMeet(b.dataset.id, 'res');
});
$('#name').addEventListener('input', e => { me.name = e.target.value; renderGo(); });
$('#rows').addEventListener('click', e => {
  const b = e.target.closest('.pk'); if (!b || M.closed) return; const k = b.dataset.k;
  if (me.picks[k] === 'o') delete me.picks[k]; else me.picks[k] = 'o';
  renderVote(); renderGo();
});
document.querySelectorAll('.tab').forEach(b => b.onclick = () => go(b.dataset.t));
$('#copy').onclick = async () => { try { await navigator.clipboard.writeText(linkOf(M.id)); toast('링크를 복사했어요'); } catch (e) { toast('링크를 길게 눌러 복사해 주세요'); } };
$('#kakao').onclick = () => share('[' + M.title + '] 되는 날짜를 골라 주세요!', linkOf(M.id));
$('#again').onclick = () => go('vote');
$('#reset').onclick = () => { editing = false; draft = { title: '', dates: [] }; $('#title').value = ''; closeMeet(); go('make'); };

$('#go').onclick = async () => {
  if (busy) return;
  if (tab === 'make') {
    busy = true; renderGo();
    const title = draft.title.trim(), dates = [...draft.dates].sort();
    try {
      const u = await ready;
      if (!u) throw new Error('noauth');
      if (editing) {
        const fixed = M.fixed && !dates.includes(M.fixed) ? null : (M.fixed || null);
        await updateDoc(doc(fb, 'meets', M.id), { title, dates, fixed });
        rememberMine(M.id, title);
        editing = false; busy = false; draft = { title: '', dates: [] }; $('#title').value = '';
        toast('고친 내용을 저장했어요'); go('res');
      } else {
        const id = newId(8);
        await setDoc(doc(fb, 'meets', id), { title, dates, owner: u, closed: false, fixed: null, created: serverTimestamp() });
        rememberMine(id, title);
        busy = false; draft = { title: '', dates: [] }; $('#title').value = '';
        await openMeet(id, 'share');
      }
    } catch (e) { busy = false; renderGo(); toast('저장하지 못했어요. 인터넷을 확인해 주세요'); }
  } else if (tab === 'share') go('vote');
  else if (tab === 'vote') {
    if (M.closed) { go('res'); return; }
    busy = true; renderGo();
    const name = me.name.trim(), prev = LS.get('moim-vote-' + M.id, null), vid = prev?.vid || newId(10);
    try {
      const u = await ready;
      if (!u) throw new Error('noauth');
      await setDoc(doc(fb, 'meets', M.id, 'votes', vid), { name, picks: { ...me.picks }, owner: u, at: serverTimestamp() });
      LS.set('moim-vote-' + M.id, { vid, name, picks: me.picks }); LS.set('moim-name', name);
      busy = false; toast(name + '님 날짜를 저장했어요'); go('res');
    } catch (e) { busy = false; renderGo(); toast(M.closed ? '마감돼서 저장할 수 없어요' : '저장하지 못했어요. 다시 눌러 주세요'); }
  } else {
    if (M.fixed) { share('[' + M.title + '] 날짜가 정해졌어요!\n' + full(M.fixed) + '에 만나요 :)', linkOf(M.id)); return; }
    const b = ranked()[0];
    share('[' + M.title + '] 지금까지 ' + votes.length + '명이 골랐어요.\n가장 좋은 날: ' + full(b.k) + ' (' + b.o.length + '명 돼요)', linkOf(M.id));
  }
};

const startId = new URLSearchParams(location.search).get('m');
if (startId && /^[a-z0-9]{4,20}$/.test(startId)) openMeet(startId); else go('make');
