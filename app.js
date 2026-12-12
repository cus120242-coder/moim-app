import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, onSnapshot, serverTimestamp, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js?v=20261212b";

const IN_KAKAO = /KAKAOTALK/i.test(navigator.userAgent);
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
const fullD = k => nice(k) + ' ' + day(k); // 12월 20일 토요일
const isKey = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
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
let draft = { title: '', dates: [], places: [] }, editing = false;
let M = null, votes = [], places = [], unsubV = null, unsubM = null, unsubP = null;
let me = { name: LS.get('moim-name', ''), picks: {}, pp: {} };
const MAXP = 20;
const blankDraft = () => ({ title: '', dates: [], places: [] });
const mapUrl = n => 'https://map.naver.com/p/search/' + encodeURIComponent(n);
const pinSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
const placeById = id => places.find(p => p.id === id);
const fixedPlace = () => (M && M.fixedPlace ? placeById(M.fixedPlace) : null);
// 잠금: 날짜 확정 → 날짜만 잠겨요. 장소 확정 → 장소만 잠겨요. 모임장 '고르기 마감' → 둘 다.
// (예전 모임은 날짜 확정 때 closed가 같이 켜졌어요. 그런 모임도 장소는 고를 수 있게 둬요)
const dateLock = () => !!(M && (M.closed || M.fixed));
const placeLock = () => !!(M && (M.fixedPlace || M.pclosed || (M.closed && !M.fixed)));
const allLock = () => dateLock() && placeLock();
// '고르기 마감'을 눌러 둘 다 잠근 상태 (예전 모임의 '확정하며 켜진 closed'는 빼고)
const closedAll = () => !!(M && M.closed && (M.pclosed || !M.fixed));
const canDelPlace = p => isHost() || (uid && p.owner === uid);
let busy = false, askDone = null;

const linkOf = id => location.origin + location.pathname + '?m=' + id;

function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2200); }

// 확인 창 (예/아니오)
function ask(title, text, yes, danger) {
  return new Promise(res => {
    $('#dlgT').textContent = title; $('#dlgP').textContent = text;
    const y = $('#dlgYes'); y.textContent = yes; y.className = danger ? 'danger' : '';
    $('#dlg').hidden = false; y.focus();
    const done = v => { $('#dlg').hidden = true; $('#dlgYes').onclick = $('#dlgNo').onclick = null; askDone = null; res(v); };
    askDone = done;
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
  $('#linkHint').hidden = !!list.length || editing || IN_KAKAO;
  $('#mineList').innerHTML = list.slice(0, 10).map(m =>
    '<div class="mrow"><button class="open" data-id="' + esc(m.id) + '"><span>' + esc(m.title) + '</span><small>결과 보기 ›</small></button>' +
    '<button class="x" data-x="' + esc(m.id) + '" aria-label="' + esc(m.title) + ' 목록에서 빼기">×</button></div>').join('');
}

function renderCal() {
  $('#editNote').hidden = !editing;
  $('#mon').textContent = view.getFullYear() + '년 ' + (view.getMonth() + 1) + '월';
  const minD = editing && draft.dates.length ? new Date(Math.min(today, parse([...draft.dates].sort()[0]))) : today;
  $('#prev').disabled = view <= new Date(minD.getFullYear(), minD.getMonth(), 1);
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
  $('#placeDraft').innerHTML = draft.places.map((p, i) => '<span class="pchip">' + esc(p.name) + '<button data-i="' + i + '" aria-label="' + esc(p.name) + ' 빼기">×</button></span>').join('');
  $('#placeHint').textContent = draft.places.length ? '후보 장소 ' + draft.places.length + '곳. 친구들도 더 넣을 수 있어요' : '친구들도 나중에 장소를 더 넣을 수 있어요';
  $('#hint').textContent = ds.length ? '후보 ' + ds.length + '개 골랐어요 · 다시 누르면 빠져요' : '후보 날짜를 콕콕 눌러 주세요';
  renderMine();
}

function renderShare() {
  $('#shTitle').textContent = M.title + ' 준비 완료!';
  $('#shSub').textContent = '후보 날짜 ' + M.dates.length + '개' + (places.length ? ' · 장소 ' + places.length + '곳' : '') + ' · 링크를 단톡방에 보내 주세요';
  $('#shHost').hidden = !isHost();
  $('#shLink').textContent = linkOf(M.id);
}

function renderVote() {
  $('#vTitle').textContent = M.title;
  $('#vSub').textContent = dateLock() ? (placeLock() ? '고르기가 마감됐어요' : '이름을 쓰고 좋은 장소를 골라 주세요') : '되는 날만 콕콕 눌러 주세요';
  $('#vHint').hidden = dateLock();
  // 날짜를 확정하면 긴 날짜 목록은 숨기고, 위 노란 알림에 정한 날짜만 보여 줘요
  $('#rows').hidden = !!M.fixed;
  const note = $('#voteNote');
  const fp = fixedPlace();
  if (M.fixed && fp) { note.hidden = false; note.textContent = full(M.fixed) + '요일, ' + fp.name + '에서 만나요!'; }
  else if (M.fixed && !placeLock()) { note.hidden = false; note.textContent = '날짜는 ' + full(M.fixed) + '요일로 정했어요. 이제 장소를 골라 주세요!'; }
  else if (M.fixed) { note.hidden = false; note.textContent = full(M.fixed) + '요일로 확정됐어요!'; }
  else if (M.closed) { note.hidden = false; note.textContent = '고르기가 마감됐어요'; }
  else note.hidden = true;
  $('#name').value = me.name;
  $('#name').disabled = allLock();
  const chk = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  $('#rows').innerHTML = M.dates.map(k => {
    const on = me.picks[k] === 'o';
    return '<button class="pk' + (on ? ' on' : '') + '" data-k="' + esc(k) + '"' + (dateLock() ? ' disabled' : '') + ' aria-pressed="' + on + '" aria-label="' + full(k) + (on ? ' 돼요' : ' 안 돼요') + '">' +
      '<span class="date"><b>' + nice(k) + '</b><small>' + day(k) + (on ? ' · 돼요' : '') + '</small></span><span class="ck">' + chk + '</span></button>';
  }).join('');
  renderPlaceRows(chk);
  renderReset();
}

// 처음부터 다시: 날짜가 열려 있으면 내 투표를 통째로 지우고, 날짜가 정해졌으면 장소 체크만 비워요
function renderReset() {
  const r = $('#resetVote'), saved = LS.get('moim-vote-' + M.id, null);
  const onlyPlaces = dateLock();
  r.hidden = !saved?.vid || allLock() || (onlyPlaces && !Object.keys(saved.pp || {}).length);
  r.textContent = onlyPlaces ? '장소 다시 고르기' : '내 투표 지우기';
}

function renderPlaceRows(chk) {
  const fp = fixedPlace(), lock = placeLock();
  $('#pvHint').textContent = fp ? '정해진 장소: ' + fp.name : places.length ? '좋은 곳만 콕콕 눌러 주세요. 지도 버튼을 누르면 위치가 보여요' : '아직 후보 장소가 없어요. 좋은 곳을 제안해 주세요';
  $('#prows').innerHTML = places.map(p => {
    const on = me.pp[p.id] === 'o';
    return '<div class="pr"><button class="pk pp' + (on ? ' on' : '') + '" data-p="' + esc(p.id) + '"' + (lock ? ' disabled' : '') + ' aria-pressed="' + on + '" aria-label="' + esc(p.name) + (on ? ' 좋아요' : '') + '">' +
      '<span class="date pname"><b>' + esc(p.name) + '</b><small>' + (p.by ? esc(p.by) + '님이 제안' : '모임장이 넣은 곳') + (on ? ', 좋아요' : '') + '</small></span><span class="ck">' + chk + '</span></button>' +
      '<a class="map" href="' + mapUrl(p.name) + '" target="_blank" rel="noopener" aria-label="' + esc(p.name) + ' 네이버 지도로 보기">' + pinSvg + '</a>' +
      (canDelPlace(p) && !lock ? '<button class="pdel" data-del="' + esc(p.id) + '" aria-label="' + esc(p.name) + ' 지우기">×</button>' : '') + '</div>';
  }).join('');
  $('#sugg').hidden = lock || places.length >= MAXP;
}

function rankedPlaces() {
  return places.map(p => {
    const o = votes.filter(v => v.pp?.[p.id] === 'o');
    return { p, o, score: o.length };
  }).sort((a, b) => b.score - a.score || (a.p.at || 0) - (b.p.at || 0));
}

function ranked() {
  return M.dates.map(k => {
    const dv = votes.filter(v => !v.nod), o = dv.filter(v => v.picks?.[k] === 'o'), x = dv.filter(v => v.picks?.[k] !== 'o');
    return { k, o, x, score: o.length };
  }).sort((a, b) => b.score - a.score || a.k.localeCompare(b.k));
}

function renderRes() {
  const N = votes.filter(v => !v.nod).length, list = ranked(), host = isHost();
  const fx = M.fixed && M.dates.includes(M.fixed) ? list.find(r => r.k === M.fixed) : null;
  const b = fx || list[0];
  const star = '<svg viewBox="0 0 110 110" aria-hidden="true"><circle cx="55" cy="55" r="40" fill="#ffc93c"/><circle cx="55" cy="55" r="26" fill="#fff" opacity=".35"/></svg>';
  const fp = fixedPlace(), pl = rankedPlaces(), bp = fp ? null : (pl[0] && pl[0].score ? pl[0] : null);
  const placeLine = fp ? '<div class="bplace">' + pinSvg + '<span>' + esc(fp.name) + '</span></div>' :
    bp ? '<div class="bplace">' + pinSvg + '<span>' + esc(bp.p.name) + '</span></div>' : '';
  const placeNote = fp ? ', 장소도 정했어요' : bp ? ', 장소는 ' + bp.o.length + '명이 좋대요' : '';
  $('#best').innerHTML = star + (fx ?
    '<small>' + esc(M.title) + ' · 날짜 확정!</small><h2>' + full(fx.k) + '</h2>' + placeLine + '<p>' + (N ? N + '명 중 ' + fx.o.length + '명 돼요' : '모임장이 정했어요') + placeNote + '</p>' :
    N && b ?
    '<small>' + esc(M.title) + ' 가장 좋은 날' + (placeLine ? '과 곳' : '') + (M.closed ? ', 마감' : '') + '</small><h2>' + full(b.k) + '</h2>' + placeLine + '<p>' + N + '명 중 ' + b.o.length + '명 돼요' + placeNote + '</p>' :
    '<small>' + esc(M.title) + '</small><h2>아직 아무도 안 골랐어요</h2>' + placeLine + '<p>단톡방에 링크를 보내 보세요</p>');
  const pc = $('#prank');
  pc.hidden = !places.length;
  pc.innerHTML = '<h2 class="ptitle">어디서 모여?</h2>' + pl.map(r => {
    const done = M.fixedPlace === r.p.id;
    return '<div class="rk' + (done ? ' done' : '') + '"><div class="rkh"><b>' + esc(r.p.name) + (done ? '<span class="badge">확정</span>' : '') +
      '</b><span>' + r.o.length + '명 좋아요</span></div>' +
      (votes.length ? '<div class="bar"><i style="width:' + (r.o.length / votes.length * 100) + '%;background:var(--yeD)"></i></div>' +
      '<div class="who">' + r.o.map(v => '<span class="w-p">' + esc(v.name) + '</span>').join('') + '</div>' : '') +
      '<div class="pbtns"><a class="fix mapl" href="' + mapUrl(r.p.name) + '" target="_blank" rel="noopener">' + pinSvg + '지도 보기</a>' +
      (host ? '<button class="fix" data-fixp="' + esc(r.p.id) + '">' + (done ? '확정 풀기' : '이곳으로 확정') + '</button>' : '') + '</div></div>';
  }).join('');
  $('#rank').innerHTML = (N || host) ? (N ? '<p class="legend2"><span class="w-o">초록 이름</span> 돼요 · <span class="w-x">줄 그은 이름</span> 안 돼요</p>' : '') + list.map(r =>
    '<div class="rk' + (M.fixed === r.k ? ' done' : '') + '"><div class="rkh"><b>' + full(r.k) + (M.fixed === r.k ? '<span class="badge">확정</span>' : '') + '</b><span>' + r.o.length + '명 돼요</span></div>' +
    (N ? '<div class="bar"><i style="width:' + (r.o.length / N * 100) + '%;background:var(--mi)"></i></div>' +
    '<div class="who">' + [...r.o.map(v => ['o', v]), ...r.x.map(v => ['x', v])].map(([c, v]) => '<span class="w-' + c + '">' + esc(v.name) + '</span>').join('') + '</div>' : '') +
    (host ? '<button class="fix" data-fix="' + esc(r.k) + '">' + (M.fixed === r.k ? '확정 풀기' : '이날로 확정') + '</button>' : '') +
    '</div>').join('')
    : '<p class="empty">아직 아무도 고르지 않았어요</p>';
  $('#again').hidden = allLock();
  $('#again').textContent = dateLock() ? '내 장소 고치기' : '내가 고른 것 고치기';
  $('#host').hidden = !host;
  $('#hClose').textContent = closedAll() ? '마감 풀기' : '고르기 마감';
}

function renderGo() {
  const g = $('#go');
  if (tab === 'make') {
    g.textContent = busy ? (editing ? '저장하는 중…' : '만드는 중…') : (editing ? '고친 내용 저장' : '모임 만들기');
    g.disabled = busy; g.classList.toggle('soft', !(draft.title.trim() && draft.dates.length));
  }
  else if (tab === 'share') { g.textContent = '나도 날짜 고르러 가기'; g.disabled = false; g.classList.remove('soft'); }
  else if (tab === 'vote') {
    if (allLock()) { g.textContent = '결과 보기'; g.disabled = false; g.classList.remove('soft'); }
    else { g.textContent = busy ? '저장하는 중…' : '다 골랐어요'; g.disabled = busy; g.classList.toggle('soft', !me.name.trim()); }
  }
  else { g.textContent = '단톡방에 결과 알리기'; g.disabled = false; g.classList.toggle('soft', !votes.length && !M.fixed && !M.fixedPlace); }
}

function renderAll() { if (tab === 'vote') renderVote(); if (tab === 'res') renderRes(); if (tab === 'share') renderShare(); renderGo(); }

function go(t, fromBack) {
  if ((t === 'vote' || t === 'res' || t === 'share') && !M) { if (!fromBack) toast('먼저 모임을 만들거나 링크로 들어와 주세요'); t = 'make'; }
  // 폰 '뒤로 가기'로 이전 화면에 돌아올 수 있게 방문 기록을 남겨요
  if (!fromBack && t !== tab) history.pushState({ t }, '', location.href);
  if (t !== 'make' && editing) { editing = false; draft = blankDraft(); $('#title').value = ''; }
  tab = t;
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + t));
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.t === t || (t === 'share' && b.dataset.t === 'make')));
  if (t === 'make') renderCal(); if (t === 'share') renderShare(); if (t === 'vote') renderVote(); if (t === 'res') renderRes();
  renderGo(); window.scrollTo({ top: 0, behavior: 'smooth' });
}

function closeMeet() {
  if (unsubV) { unsubV(); unsubV = null; } if (unsubM) { unsubM(); unsubM = null; } if (unsubP) { unsubP(); unsubP = null; }
  M = null; votes = []; places = []; history.replaceState({ t: tab }, '', location.pathname);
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
    M = clean(id, s.data());
    rememberMine(id, M.title);
    const mine = LS.get('moim-vote-' + id, null);
    me = { name: mine?.name || LS.get('moim-name', ''), picks: Object.fromEntries(Object.entries(mine?.picks || {}).filter(([k, v]) => v === 'o' && M.dates.includes(k))), pp: { ...(mine?.pp || {}) } };
    try { places = (await getDocs(collection(fb, 'meets', id, 'places'))).docs.map(placeOf); } catch (e) { places = []; }
    unsubP = onSnapshot(collection(fb, 'meets', id, 'places'), snap => {
      places = snap.docs.map(placeOf).sort((a, b) => a.at - b.at);
      for (const k of Object.keys(me.pp)) if (!placeById(k)) delete me.pp[k];
      renderAll();
    }, () => {});
    unsubV = onSnapshot(collection(fb, 'meets', id, 'votes'), snap => {
      votes = snap.docs.map(d => d.data()).filter(v => v && v.name);
      if (tab === 'res') renderRes(); renderGo();
    }, () => toast('결과를 불러오지 못했어요'));
    unsubM = onSnapshot(doc(fb, 'meets', id), snap => {
      if (!M || M.id !== id) return;
      if (!snap.exists()) { toast('모임장이 이 모임을 지웠어요'); forgetMine(id); closeMeet(); go('make'); return; }
      M = clean(id, snap.data()); renderAll();
    }, () => {});
    history.replaceState({ t: tab }, '', '?m=' + id);
    go(then || (mine || allLock() ? 'res' : 'vote'));
  } catch (e) { toast('불러오지 못했어요. 인터넷을 확인해 주세요'); go('make'); }
  finally { clearTimeout(timer); $('#load').hidden = true; $('#load').textContent = '모임을 불러오는 중이에요…'; }
}

function clean(id, x) {
  const dates = (Array.isArray(x.dates) ? x.dates : []).filter(isKey);
  return { ...x, id, title: String(x.title || ''), dates, fixed: isKey(x.fixed) && dates.includes(x.fixed) ? x.fixed : null };
}

function placeOf(d) { const x = d.data() || {}; return { id: d.id, name: x.name || '', by: x.by || '', owner: x.owner || '', at: x.at?.toMillis?.() || 0 }; }

// 장소 넣기 (모임장·친구 모두). 새 장소를 넣은 사람은 그곳을 '좋아요'로 콕
async function addPlace(name, by) {
  name = name.trim();
  if (!name) { toast('장소 이름을 써 주세요'); return false; }
  if (places.length >= MAXP) { toast('후보 장소는 ' + MAXP + '곳까지예요'); return false; }
  if (places.some(p => p.name.replace(/\s/g, '') === name.replace(/\s/g, ''))) { toast('이미 있는 장소예요'); return false; }
  try {
    const u = await ready; if (!u) throw new Error('noauth');
    const pid = newId(8);
    await setDoc(doc(fb, 'meets', M.id, 'places', pid), { name, by: by || '', owner: u, at: serverTimestamp() });
    return pid;
  } catch (e) { toast(placeLock() ? '마감돼서 넣을 수 없어요' : '넣지 못했어요. 인터넷을 확인해 주세요'); return false; }
}

// ── 모임장 기능 ──
async function hostUpdate(data, okMsg) {
  try { await updateDoc(doc(fb, 'meets', M.id), data); if (okMsg) toast(okMsg); return true; }
  catch (e) { toast(isHost() ? '바꾸지 못했어요. 인터넷을 확인하고 다시 눌러 주세요' : '모임장 메뉴는 모임을 만든 폰에서만 쓸 수 있어요'); return false; }
}

$('#prank').addEventListener('click', async e => {
  const b = e.target.closest('.fix'); if (!b || !isHost()) return;
  const id = b.dataset.fixp, p = placeById(id); if (!p) return;
  if (M.fixedPlace === id) {
    if (await ask('장소 확정을 풀까요?', closedAll() ? '마감은 그대로라 친구들은 아직 장소를 못 골라요.' : '친구들이 다시 장소를 고를 수 있어요.', '확정 풀기'))
      await hostUpdate({ fixedPlace: null }, '장소 확정을 풀었어요');
    return;
  }
  if (await ask('이곳으로 확정할까요?', '"' + p.name + '"이(가) 친구들 화면에도 크게 보여요.', '확정하기'))
    await hostUpdate({ fixedPlace: id }, '장소를 확정했어요!');
});
$('#rank').addEventListener('click', async e => {
  const b = e.target.closest('.fix'); if (!b || !isHost()) return;
  const k = b.dataset.fix;
  if (M.fixed === k) {
    // 날짜 확정만 풀어요. '고르기 마감'은 그대로 둬요 (예전 모임의 확정용 closed만 같이 꺼요)
    const legacy = M.closed && !M.pclosed;
    if (await ask('날짜 확정을 풀까요?', closedAll() ? '마감은 그대로라 친구들은 아직 못 골라요.' : '친구들이 다시 날짜를 고를 수 있어요.', '확정 풀기'))
      await hostUpdate(legacy ? { fixed: null, closed: false } : { fixed: null }, '날짜 확정을 풀었어요');
    return;
  }
  if (await ask(fullD(k) + '로 확정할까요?', '친구들 화면에도 확정된 날짜가 크게 보이고, 날짜는 더 고를 수 없어요.' + (placeLock() ? '' : ' 장소는 계속 고를 수 있어요.'), '확정하기'))
    await hostUpdate({ fixed: k }, fullD(k) + '로 확정했어요!');
});
$('#hClose').onclick = async () => {
  if (!isHost()) return;
  if (closedAll()) {
    if (await ask('마감을 풀까요?', '친구들이 다시 고를 수 있어요.' + (M.fixed ? ' 확정한 날짜는 그대로예요.' : '') + (M.fixedPlace ? ' 확정한 장소도 그대로예요.' : ''), '마감 풀기'))
      await hostUpdate({ closed: false, pclosed: false }, '마감을 풀었어요');
  }
  else if (await ask('고르기를 마감할까요?', '마감하면 친구들이 더 이상 날짜·장소를 고르거나 고칠 수 없어요. 나중에 다시 풀 수 있어요.', '마감하기'))
    await hostUpdate({ closed: true, pclosed: true }, '마감했어요');
};
$('#hEdit').onclick = () => {
  if (!isHost()) return;
  editing = true; draft = { title: M.title, dates: [...M.dates], places: places.map(p => ({ id: p.id, name: p.name })), orig: places.map(p => p.id) }; $('#title').value = M.title;
  const f = parse([...M.dates].sort()[0]), s = f >= today ? f : today; view = new Date(s.getFullYear(), s.getMonth(), 1);
  tab = 'make';
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-make'));
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.t === 'make'));
  renderCal(); renderGo(); window.scrollTo({ top: 0, behavior: 'smooth' });
};
$('#editCancel').onclick = () => { editing = false; draft = blankDraft(); $('#title').value = ''; go('res'); };
$('#hDel').onclick = async () => {
  if (!isHost()) return;
  if (!await ask('모임을 지울까요?', '"' + M.title + '" 모임과 친구들이 고른 날짜가 모두 지워져요. 되돌릴 수 없어요.', '지우기', true)) return;
  const id = M.id;
  try {
    // 투표·장소·모임을 한 번에 지워요 (중간에 끊겨서 반만 지워지는 일이 없게)
    const vs = await getDocs(collection(fb, 'meets', id, 'votes'));
    const ps = await getDocs(collection(fb, 'meets', id, 'places'));
    const wb = writeBatch(fb);
    for (const d of vs.docs) wb.delete(d.ref);
    for (const d of ps.docs) wb.delete(d.ref);
    wb.delete(doc(fb, 'meets', id));
    if (unsubP) { unsubP(); unsubP = null; }
    if (unsubM) { unsubM(); unsubM = null; }
    await wb.commit();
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
function addDraftPlace() {
  const i = $('#placeIn'), n = i.value.trim();
  if (!n) { toast('장소 이름을 써 주세요'); return; }
  if (draft.places.length >= MAXP) { toast('후보 장소는 ' + MAXP + '곳까지예요'); return; }
  if (draft.places.some(p => p.name.replace(/\s/g, '') === n.replace(/\s/g, ''))) { toast('이미 넣은 장소예요'); return; }
  draft.places.push({ name: n }); i.value = ''; renderCal();
}
$('#placeAdd').onclick = addDraftPlace;
$('#placeIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addDraftPlace(); } });
$('#placeDraft').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; draft.places.splice(+b.dataset.i, 1); renderCal(); });
async function suggest() {
  const i = $('#suggIn'), n = i.value;
  const pid = await addPlace(n, isHost() ? '' : (me.name.trim() || '친구'));
  if (pid) { i.value = ''; toast('장소를 넣었어요'); renderGo(); }
}
$('#suggAdd').onclick = suggest;
$('#resetVote').onclick = async () => {
  if (busy || !M) return;
  const prev = LS.get('moim-vote-' + M.id, null); if (!prev?.vid) return;
  const ref = doc(fb, 'meets', M.id, 'votes', prev.vid);
  if (!dateLock()) {
    if (!await ask('내 투표를 지울까요?', '이름과 고른 날짜·장소가 모두 지워지고 결과에서도 빠져요.', '지우기', true)) return;
    busy = true; renderGo();
    try {
      await deleteDoc(ref);
      LS.del('moim-vote-' + M.id); me = { name: '', picks: {}, pp: {} };
      toast('내 투표를 지웠어요');
    } catch (e) { toast('지우지 못했어요. 다시 눌러 주세요'); }
  } else {
    if (!await ask('장소를 다시 고를까요?', '이름과 날짜는 그대로 두고, 고른 장소만 모두 비워요.', '비우기')) return;
    busy = true; renderGo();
    try {
      await updateDoc(ref, { pp: {}, at: serverTimestamp() });
      LS.set('moim-vote-' + M.id, { ...prev, pp: {} }); me.pp = {};
      toast('고른 장소를 비웠어요');
    } catch (e) { toast('비우지 못했어요. 다시 눌러 주세요'); }
  }
  busy = false; renderVote(); renderGo();
};
$('#suggIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); suggest(); } });
$('#prows').addEventListener('click', async e => {
  const d = e.target.closest('.pdel');
  if (d) {
    const p = placeById(d.dataset.del); if (!p) return;
    if (!await ask('장소를 지울까요?', '"' + p.name + '"이(가) 후보에서 빠져요.', '지우기', true)) return;
    try {
      await deleteDoc(doc(fb, 'meets', M.id, 'places', p.id));
      if (M.fixedPlace === p.id && isHost()) await updateDoc(doc(fb, 'meets', M.id), { fixedPlace: null });
      toast('장소를 지웠어요');
    } catch (err) { toast('지우지 못했어요'); }
    return;
  }
  const b = e.target.closest('.pp'); if (!b || b.disabled) return; const k = b.dataset.p;
  if (me.pp[k] === 'o') delete me.pp[k]; else me.pp[k] = 'o';
  renderVote(); renderGo();
});
$('#name').addEventListener('input', e => { me.name = e.target.value; renderGo(); });
$('#rows').addEventListener('click', e => {
  const b = e.target.closest('.pk'); if (!b || dateLock()) return; const k = b.dataset.k;
  if (me.picks[k] === 'o') delete me.picks[k]; else me.picks[k] = 'o';
  renderVote(); renderGo();
});
document.querySelectorAll('.tab').forEach(b => b.onclick = () => go(b.dataset.t));
$('#copy').onclick = async () => { try { await navigator.clipboard.writeText(linkOf(M.id)); toast('링크를 복사했어요'); } catch (e) { toast('링크를 길게 눌러 복사해 주세요'); } };
$('#kakao').onclick = () => share('[' + M.title + '] 언제 모일지 정해요!\n링크 눌러서 이름 쓰고 되는 날' + (places.length ? '과 좋은 장소' : '') + '만 콕콕 눌러 주세요. 가입 없이 1분이면 돼요', linkOf(M.id));
$('#again').onclick = () => go('vote');
$('#reset').onclick = async () => {
  if (!await ask('새 모임을 만들까요?', '지금 모임은 만들기 화면의 "내 모임" 목록에서 다시 열 수 있어요.', '새 모임 만들기')) return;
  editing = false; draft = blankDraft(); $('#title').value = ''; closeMeet(); go('make'); };

$('#go').onclick = async () => {
  if (busy) return;
  if (tab === 'make') {
    if (!draft.title.trim()) { needInput('#title', '모임 이름을 써 주세요'); return; }
    if (!draft.dates.length) { needInput('#cal', '후보 날짜를 하나 이상 눌러 주세요'); return; }
    if (editing) {
      // 뺀 날짜·장소에 친구들이 고른 기록이 있으면 먼저 물어봐요
      const keepP = new Set(draft.places.filter(p => p.id).map(p => p.id));
      const lostD = M.dates.filter(k => !draft.dates.includes(k) && votes.some(v => v.picks?.[k] === 'o'));
      const lostP = (draft.orig || []).filter(id => !keepP.has(id) && votes.some(v => v.pp?.[id] === 'o'));
      const lost = [lostD.length ? '날짜 ' + lostD.length + '개' : '', lostP.length ? '장소 ' + lostP.length + '곳' : ''].filter(Boolean).join(', ');
      const unfix = M.fixed && !draft.dates.includes(M.fixed);
      const msg = (lost ? '뺀 ' + lost + '에 친구들이 고른 기록은 사라져요. ' : '') + (unfix ? '확정한 날짜를 빼서 확정이 풀려요. ' : '') + '저장할까요?';
      if ((lost || unfix) && !await ask('뺀 것이 있어요', msg, '저장하기')) return;
    }
    busy = true; renderGo();
    const title = draft.title.trim(), dates = [...draft.dates].sort();
    try {
      const u = await ready;
      if (!u) throw new Error('noauth');
      if (editing) {
        const fixed = M.fixed && !dates.includes(M.fixed) ? null : (M.fixed || null);
        const keep = new Set(draft.places.filter(p => p.id).map(p => p.id));
        // 고치기를 시작할 때 있던 장소 중 모임장이 뺀 것만 지워요 (그 사이 친구가 넣은 장소는 그대로)
        const gone = (draft.orig || []).filter(id => !keep.has(id));
        const fixedPlace = M.fixedPlace && !gone.includes(M.fixedPlace) ? M.fixedPlace : null;
        const wb = writeBatch(fb);
        wb.update(doc(fb, 'meets', M.id), { title, dates, fixed, fixedPlace });
        for (const pid of gone) wb.delete(doc(fb, 'meets', M.id, 'places', pid));
        for (const p of draft.places.filter(p => !p.id)) wb.set(doc(fb, 'meets', M.id, 'places', newId(8)), { name: p.name, by: '', owner: u, at: serverTimestamp() });
        await wb.commit();
        rememberMine(M.id, title);
        editing = false; busy = false; draft = blankDraft(); $('#title').value = '';
        toast('고친 내용을 저장했어요'); go('res');
      } else {
        const id = newId(8);
        // 모임과 장소를 한 번에 저장해요 (반만 저장돼서 같은 모임이 두 개 생기지 않게)
        const wb = writeBatch(fb);
        wb.set(doc(fb, 'meets', id), { title, dates, owner: u, closed: false, fixed: null, fixedPlace: null, created: serverTimestamp() });
        for (const p of draft.places) wb.set(doc(fb, 'meets', id, 'places', newId(8)), { name: p.name, by: '', owner: u, at: serverTimestamp() });
        await wb.commit();
        rememberMine(id, title);
        busy = false; draft = blankDraft(); $('#title').value = '';
        await openMeet(id, 'share');
      }
    } catch (e) { busy = false; renderGo(); toast('저장하지 못했어요. 인터넷을 확인해 주세요'); }
  } else if (tab === 'share') go('vote');
  else if (tab === 'vote') {
    if (allLock()) { go('res'); return; }
    if (!me.name.trim()) { needInput('#name', '이름을 먼저 써 주세요'); return; }
    busy = true; renderGo();
    const name = me.name.trim(), prev = LS.get('moim-vote-' + M.id, null);
    let vid = prev?.vid || newId(10);
    try {
      const u = await ready;
      if (!u) throw new Error('noauth');
      // 날짜가 잠겼으면 날짜 고른 것은 그대로 두고 장소만 바꿔요
      // 지금 후보에 있는 날짜만 저장해요
      let picks = Object.fromEntries(Object.entries(me.picks).filter(([k]) => M.dates.includes(k))), nod = false;
      let pp = { ...me.pp };
      if (dateLock() || placeLock()) {
        // 잠긴 쪽은 예전에 저장한 그대로 둬요
        const old = prev ? await getDoc(doc(fb, 'meets', M.id, 'votes', vid)) : null, od = old && old.exists() ? old.data() : null;
        if (dateLock()) { picks = od ? { ...(od.picks || {}) } : {}; nod = !od || !!od.nod; }
        if (placeLock()) pp = od ? { ...(od.pp || {}) } : {};
      }
      const data = { name, picks, nod, pp, owner: u, at: serverTimestamp() };
      try { await setDoc(doc(fb, 'meets', M.id, 'votes', vid), data); }
      catch (err) {
        // 이 폰의 열쇠가 바뀌어 예전 투표를 못 고치면, 새 투표로 저장해요
        if (err?.code !== 'permission-denied' || !prev?.vid || allLock()) throw err;
        vid = newId(10); await setDoc(doc(fb, 'meets', M.id, 'votes', vid), data);
      }
      LS.set('moim-vote-' + M.id, { vid, name, picks, pp }); LS.set('moim-name', name); rememberMine(M.id, M.title);
      busy = false; toast(name + '님 고른 것을 저장했어요'); go('res');
    } catch (e) { busy = false; renderGo(); toast(allLock() ? '마감돼서 저장할 수 없어요' : '저장하지 못했어요. 다시 눌러 주세요'); }
  } else {
    const fp = fixedPlace(), bp = rankedPlaces()[0];
    if (M.fixed && fp) { share('[' + M.title + '] 정해졌어요!\n' + full(M.fixed) + '요일, ' + fp.name + '에서 만나요!', linkOf(M.id)); return; }
    if (M.fixed) { share('[' + M.title + '] 날짜가 정해졌어요!\n' + full(M.fixed) + '요일에 만나요!' + (!placeLock() ? '\n어디서 만날지 좋은 곳을 골라 주세요' + (bp && bp.score ? ' (지금은 ' + bp.p.name + ' ' + bp.o.length + '명)' : '') : ''), linkOf(M.id)); return; }
    const b = ranked()[0], N = votes.filter(v => !v.nod).length;
    if (!N || !b) { share('[' + M.title + '] 아직 아무도 날짜를 안 골랐어요.\n링크 눌러서 되는 날을 골라 주세요!', linkOf(M.id)); return; }
    share('[' + M.title + '] 지금까지 ' + N + '명이 골랐어요.\n가장 좋은 날: ' + fullD(b.k) + ' (' + b.o.length + '명 돼요)' +
      (fp ? '\n장소 확정: ' + fp.name : bp && bp.score ? '\n가장 좋은 곳: ' + bp.p.name + ' (' + bp.o.length + '명 좋아요)' : ''), linkOf(M.id));
  }
};

// 빠진 칸이 있으면 알려 주고 그 칸으로 데려가요
function needInput(sel, msg) {
  toast(msg);
  const el = $(sel); el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (el.tagName === 'INPUT') setTimeout(() => el.focus({ preventScroll: true }), 350);
}

// 폰 '뒤로 가기': 확인 창이 떠 있으면 창만 닫고, 아니면 이전 화면으로
addEventListener('popstate', e => {
  if (askDone) { askDone(false); history.pushState({ t: tab }, '', location.href); return; }
  const t = e.state?.t; if (t && t !== tab) go(t, true);
});

// 글자를 쓰는 동안에는 아래 탭바를 숨겨서 화면을 넓게 써요
document.addEventListener('focusin', e => { if (e.target.matches('input')) document.body.classList.add('typing'); });
// (바로 없애면 버튼이 움직여서 누른 게 빗나가요. 누르기가 끝난 뒤에 탭바를 다시 보여 줘요)
document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.matches('input')) document.body.classList.remove('typing'); }, 400));

// 홈 화면 앱(설치한 앱)에서는 받은 링크를 붙여 넣어 열 수 있어요
$('#pasteOpen').onclick = () => {
  const v = $('#pasteIn').value.trim(), m = v.match(/[?&]m=([a-z0-9]{4,20})/) || v.match(/^([a-z0-9]{4,20})$/);
  if (!m) { toast('모임 링크를 붙여 넣어 주세요'); return; }
  $('#pasteIn').value = ''; openMeet(m[1]);
};
$('#paste').hidden = !matchMedia('(display-mode: standalone)').matches && !navigator.standalone;

const startId = new URLSearchParams(location.search).get('m');
history.replaceState({ t: tab }, '', location.href);
if (startId && /^[a-z0-9]{4,20}$/.test(startId)) openMeet(startId); else go('make', true);
