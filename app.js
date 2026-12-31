'use strict';
/* 내 가계부: 노트북이 결제 문자를 정리해 드라이브 "내 가계부" 폴더에 넣어 두면, 이 앱이 읽어서 보여 준다.
   앱에서 적거나 고친 것은 같은 폴더의 "폰 입력" 파일에 쌓이고, 노트북이 가져가 합친다.
   이 코드에는 개인 자료가 없다. */
const CLIENT_ID = '852022044128-tqvst37dsfp0pctol9jnp6cj1c8nt2gs.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';   // 이 앱이 만든 파일만 볼 수 있음
const FOLDER = '내 가계부', DATA = '가계부 자료.json';
const $ = s => document.querySelector(s);
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('gb_' + k)); return v ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem('gb_' + k, JSON.stringify(v)); }
};
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const won = n => n.toLocaleString('ko-KR') + '원';
const sum = L => L.reduce((a, r) => a + r.w, 0);
const shift = (ym, n) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
let lastId = 0;
const uid = () => (lastId = Math.max(Date.now(), lastId + 1)) + '-' + Math.random().toString(36).slice(2, 8).padEnd(6, '0');
const ICON = { '병원·약국': '🏥', '기름값': '⛽', '식사': '🍚', '마트·편의점': '🛒', '카페·간식': '☕', '쇼핑': '🛍️', '여가·운동': '🏃', '교육': '📚', '여행·숙박': '🧳', '택시·교통': '🚕', '자동차·주차': '🚗', '미용': '💈', '통신·구독': '📱', '세금·공과금': '🧾', '주거·대출': '🏠', '보험': '🛡️', '모임·경조사': '🎁', '카드 청구(내역 모름)': '💳' };
const icon = c => ICON[c] || '•';

function el(parent, tag, cls, text, attr) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  if (attr) for (const [k, v] of Object.entries(attr)) e.setAttribute(k, v);
  if (parent) parent.append(e);
  return e;
}
function btn(parent, cls, text, fn, label) { const b = el(parent, 'button', cls, text, { type: 'button' }); if (label) b.setAttribute('aria-label', label); b.onclick = fn; return b; }
let toastTimer; const toastBox = $('#toast');
function toast(t, act, fn) {
  const o = toastBox; ($('#dlg').open ? $('#dlg') : document.body).append(o); o.replaceChildren(); el(o, 'span', '', t);
  if (act) btn(o, '', act, () => { o.hidden = true; fn(); });
  o.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { o.hidden = true; }, act ? 8000 : 3500);
}

/* ---------- 자료 ---------- */
let base = LS.get('data', null), events = LS.get('events', []), conf = LS.get('conf', {}), sent = LS.get('sent', ''), cats = LS.get('cats', { live: [], hide: [] });
if (!conf.device) { conf.device = Math.random().toString(36).slice(2, 8); LS.set('conf', conf); }
let S = { rows: [], fix: [], car: [], plan: [], cats: [], budget: 0, wait: 0, calc: new Map() }, rowMap = new Map();
function build() {
  const b = base || { rows: [], fix: {}, car: {}, plan: {}, cats: [], budget: 0, done: [] }, done = new Set(b.done || []);
  const rows = new Map((b.rows || []).map(([k, d, h, s, c, w, p, f, m]) => [k, { k, d, h, s, c, w, p, b: f, m }])), all = new Map([...rows].map(([k, r]) => [k, { ...r }]));
  const fix = new Map(Object.entries(b.fix || {}).map(([k, v]) => [k, { ...v, k }])); const car = new Map(Object.entries(b.car || {}).map(([k, v]) => [k, { ...v, k }])); const plan = new Map(Object.entries(b.plan || {}).map(([k, v]) => [k, { ...v, k }])); let budget = b.budget || 0, wait = 0;
  for (const e of events) {
    if (done.has(e.id)) continue; wait++;
    if (e.type === 'add') { const r = { h: '', s: '', c: '기타', p: '', m: '', ...e.v, k: e.k, b: '폰에서 적음', wait: true }; rows.set(e.k, r); all.set(e.k, { ...r }); }
    else if (e.type === 'edit' && rows.has(e.k)) { Object.assign(rows.get(e.k), e.v, { wait: true }); Object.assign(all.get(e.k), e.v); }
    else if (e.type === 'del') rows.delete(e.k);
    else if (e.type === 'undel' && all.has(e.k)) rows.set(e.k, { ...all.get(e.k) });
    else if (e.type === 'fix') fix.set(e.k, { ...e.v, k: e.k });
    else if (e.type === 'fixdel') fix.delete(e.k);
    else if (e.type === 'car') car.set(e.k, { ...e.v, k: e.k });
    else if (e.type === 'plan') plan.set(e.k, { ...e.v, k: e.k });
    else if (e.type === 'plandel') plan.delete(e.k);
    else if (e.type === 'cardel') car.delete(e.k);
    else if (e.type === 'budget') budget = e.v.w;
  }
  const L = [...rows.values()].sort((a, c) => (c.d + c.h).localeCompare(a.d + a.h));
  const F = [...fix.values()].sort((a, c) => a.day - c.day || a.n.localeCompare(c.n));
  const base0 = b.cats?.length ? b.cats : ['식사', '마트·편의점', '카페·간식', '기타'];
  const C = [...car.values()].sort((a, c) => (c.d + c.k).localeCompare(a.d + a.k));
  const used = [...L.map(r => r.c), ...F.map(f => f.c)], pickable = [...base0, ...cats.live].filter(c => !cats.hide.includes(c));
  S = { rows: L, fix: F, car: C, plan: [...plan.values()].sort((a, c) => (a.d || '9').localeCompare(c.d || '9')), budget, wait, cats: [...new Set([...pickable, ...used])], known: [...new Set([...base0, ...used])] };
  rowMap = new Map(L.map(r => [r.k, r])); S.calc = new Map(S.plan.filter(p => p.t === 'in').map(p => [p.k, calcOf(p)]));
}
const rowsOf = p => p.rows.map(k => rowMap.get(k)).filter(Boolean);
const calcOf = (p, all = S.plan) => p.t === 'in' ? Claim.calc(p, rowsOf(p), Claim.before(p, all, rowsOf)) : null;
function put(...list) {
  for (const e of list) events.push({ id: uid(), v: {}, ...e });
  LS.set('events', events); build(); draw(); sync();
}
/* 자동차: 차와 할 일이 같으면 가장 최근 기록의 "다음"만 남긴다 */
const cars = () => [...new Set(S.car.map(r => r.car).filter(Boolean))].sort();
const kmOf = c => Math.max(0, ...S.car.filter(r => r.car === c).map(r => r.km));
function dues() {
  const m = new Map(); for (const r of S.car) { const k = r.car + '|' + r.n; if (r.n !== KM && !m.has(k)) m.set(k, r); }
  return [...m.values()].filter(r => r.nd || r.nk).map(r => {
    const days = r.nd ? Math.round((new Date(r.nd) - new Date(today())) / 864e5) : null, left = r.nk && kmOf(r.car) ? r.nk - kmOf(r.car) : null;
    return { r, days, left, late: days !== null && days < 0 || left !== null && left <= 0, soon: days !== null && days <= 30 || left !== null && left <= 1000 };
  }).sort((a, b) => (b.late - a.late) || (b.soon - a.soon) || (a.r.nd || '9').localeCompare(b.r.nd || '9'));
}
const KM = '주행거리', JOBS = ['엔진오일', '타이어', '배터리', '브레이크', '에어컨 필터', '와이퍼', '미션오일', '냉각수', '자동차검사', '자동차보험', '자동차세', '세차'];
/* 돈 일정: t가 out이면 낼 돈, in이면 받을 돈(보험금). rows는 묶어 둔 병원비 내역 */
const ST = { todo: '신청 전', sent: '신청함', got: '받음', no: '못 받음', none: '신청 안 함' };
const daysTo = d => Math.round((new Date(d) - new Date(today())) / 864e5);
const addYear = (d, n) => { const y = +d.slice(0, 4) + n, r = `${y}${d.slice(4)}`; return r.endsWith('02-29') && new Date(y, 1, 29).getDate() !== 29 ? `${y}-02-28` : r; };
function outs() {   // 앞으로 31일 고정비 + 적어 둔 낼 돈 + 자동차 다음 날짜
  const L = [], t = today(), end = ymd(new Date(Date.now() + 31 * 864e5));
  for (const m of [t.slice(0, 7), shift(t.slice(0, 7), 1), shift(t.slice(0, 7), 2)]) for (const f of fixOf(m)) { const d = `${m}-${pad(Math.min(f.day, new Date(+m.slice(0, 4), +m.slice(5), 0).getDate()))}`; if (d >= t && d <= end) L.push({ d, n: f.n, w: f.w, sub: '고정비', chk: f.chk, go: () => editFix(f) }); }
  for (const p of S.plan) if (p.t === 'out' && p.st === 'todo') L.push({ d: p.d, n: p.n, w: p.w, sub: [p.by, p.rep && '해마다', p.m].filter(Boolean).join(' · '), chk: p.chk, go: () => editPlan(p) });
  for (const { r } of dues()) if (r.nd) L.push({ d: r.nd, n: r.n, w: 0, sub: ['자동차', r.car].filter(Boolean).join(' · '), chk: r.chk, go: () => editCar(r) });
  return L.sort((a, b) => (a.d || '0').localeCompare(b.d || '0'));
}
/* 청구 기한: 진료일부터 2년. 1년이 지나면 눈에 띄게 */
function limit(d) { if (!d) return null; const end = addYear(d, 2), left = daysTo(end); return { end, left, old: today() >= addYear(d, 1), text: left < 0 ? '청구 기한 지남' : left <= 90 ? `청구 기한 ${left}일 남음` : `청구 기한 ${end}` }; }
const firstDay = p => rowsOf(p).map(r => r.d).sort()[0] || p.d, insured = p => p.t === 'in' && !!(p.kd || p.rows.length || p.dc || p.dl || /생명|화재|손해|손보|보험|해상/.test(p.by + p.n));
const failed = p => p.st === 'todo' && S.calc.get(p.k)?.why || '';   // 신청해도 받을 돈이 없는 건
const expect = c => c && c.est ? (c.upto ? '많아야 ' : '예상 ') + won(c.est) : '';
function unclaimed() {   // 아직 보험금 표시를 안 한 병원비(2년 안)
  const used = new Set(S.plan.flatMap(p => p.rows)), from = addYear(today(), -2), m = new Map();
  for (const r of S.rows) if (r.c === '병원·약국' && r.w > 0 && r.d >= from && !used.has(r.k)) { const n = r.s || '(이름 없음)'; m.has(n) ? m.get(n).push(r) : m.set(n, [r]); }
  const g = [];   // 문자에서 이름이 잘린 같은 병원을 묶는다
  for (const [n, R] of [...m].sort((a, b) => b[0].length - a[0].length)) { const q = n.length >= 5 && g.find(x => x[0].startsWith(n)); q ? q[1].push(...R) : g.push([n, [...R]]); }
  const ok = [], low = [];   // 공제보다 작은 방문은 따로 모은다
  for (const [n, R] of g) {
    R.sort((a, b) => b.d.localeCompare(a.d)); const kd = Claim.guess(n), day = {}; for (const r of R) day[r.d] = (day[r.d] || 0) + r.w;
    const A = R.filter(r => !Claim.low(kd, day[r.d])), B = R.filter(r => Claim.low(kd, day[r.d])); if (A.length) ok.push([n, A]); if (B.length) low.push([n, B]);
  }
  const by = (a, b) => sum(b[1]) - sum(a[1]); return { ok: ok.sort(by), low: low.sort(by) };
}
const fixOf = ym => S.fix.filter(f => f.from <= ym && (!f.to || f.to >= ym));

/* ---------- 구글 드라이브 ---------- */
class AuthError extends Error { }
const G = {
  client: null,
  token() {
    for (const k of ['gb_token', 'gtoken']) { try { const t = JSON.parse(localStorage.getItem(k)); if (t && t.exp > Date.now() + 60000) return t.token; } catch { } }   // 플래너에서 이미 로그인했으면 함께 씀
    return null;
  },
  drop() { localStorage.removeItem('gb_token'); localStorage.removeItem('gtoken'); },
  login() {   // 화면을 누른 때에만 부른다(로그인 창이 막히지 않게)
    return new Promise((ok, no) => {
      if (!window.google?.accounts?.oauth2) return no(new Error('인터넷 연결을 확인하고 다시 눌러 주세요.'));
      this.client ??= google.accounts.oauth2.initTokenClient({ client_id: CLIENT_ID, scope: SCOPE, callback() { } });
      this.client.callback = r => {
        if (r.error) return no(new Error('로그인하지 못했습니다. 다시 눌러 주세요.'));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return no(new Error('드라이브 권한에 체크해 주세요.'));
        localStorage.setItem('gb_token', JSON.stringify({ token: r.access_token, exp: Date.now() + r.expires_in * 1000 })); conf.linked = true; LS.set('conf', conf); ok();
      };
      this.client.error_callback = e => no(new Error(e.type === 'popup_failed_to_open' ? '로그인 창이 막혔습니다. 크롬에서 주소를 열어 다시 눌러 주세요.' : '로그인 창이 닫혔습니다. 다시 눌러 주세요.'));
      this.client.requestAccessToken({ prompt: '' });
    });
  },
  async req(url, o = {}) {
    const t = this.token(); if (!t) throw new AuthError('login');
    const r = await fetch(url.startsWith('https://') ? url : 'https://www.googleapis.com/' + url, { ...o, headers: { Authorization: 'Bearer ' + t, ...o.headers } });
    if (r.status === 401) { this.drop(); throw new AuthError('login'); }
    if (!r.ok) { const e = new Error('드라이브 오류 ' + r.status); e.status = r.status; throw e; }
    return r.json();
  },
  async find(q) { return (await this.req(`drive/v3/files?q=${encodeURIComponent(q + ' and trashed=false')}&orderBy=createdTime&fields=files(id)&spaces=drive`)).files[0]?.id; },
  async file(key, name) {
    if (conf[key]) return conf[key];
    let id = await this.find(`name='${name}' and '${conf.folder}' in parents`);
    if (!id) {
      const f = new FormData();
      f.append('metadata', new Blob([JSON.stringify({ name, parents: [conf.folder] })], { type: 'application/json' }));
      f.append('file', new Blob(['{}'], { type: 'application/json' }));
      id = (await this.req('upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', body: f })).id;
    }
    conf[key] = id; LS.set('conf', conf); return id;
  },
  async ready() {
    if (conf.folder) { try { const f = await this.req(`drive/v3/files/${conf.folder}?fields=trashed`); if (f.trashed) conf.folder = ''; } catch (e) { if (e.status !== 404) throw e; conf.folder = ''; } }
    if (!conf.folder) {
      conf.dataId = conf.mineId = ''; const T = 'application/vnd.google-apps.folder'; sent = '';
      conf.folder = await this.find(`name='${FOLDER}' and mimeType='${T}'`) || (await this.req('drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER, mimeType: T }) })).id;
      LS.set('conf', conf);
    }
    await this.file('dataId', DATA); await this.file('mineId', `폰 입력 ${conf.device}.json`);
  }
};
/* 구글 시트 "가계부 DB". 문제가 있어도 가계부 자체는 그대로 돌아간다 */
const sheetApp = {
  items: t => new Map(S[t].map(x => [x.k, x])), cats: () => S.known, uid,
  made: () => base?.made ? Date.parse(base.made.replace(' ', 'T') + ':00+09:00') || 0 : 0,
  pending() { const done = new Set(base?.done || []), m = new Map(); for (const e of events) if (!done.has(e.id)) m.set(e.k, Math.max(m.get(e.k) || 0, e.src === 'sheet' ? 0 : +e.id.slice(0, 13))); return m; },
  apply(L) { for (const e of L) events.push({ id: uid(), ...e, src: 'sheet' }); LS.set('events', events); build(); },
  setCats(live, hide) { const c = { live, hide }; if (JSON.stringify(c) !== JSON.stringify(cats)) { cats = c; LS.set('cats', cats); build(); } }
};
sheetApp.norm = (id, v) => { const p = { ...v, k: id, rows: v.rows ? v.rows.split(',') : [] }, c = calcOf(p, S.plan.filter(x => x.k !== id)); return c && c.V.length ? c.est : v.w; };
let sheetInfo = { errors: 0, problem: '' };
async function syncSheet() {
  if (!Array.isArray(base?.rows)) return;
  try { sheetInfo = await Sheet.run(G, conf, sheetApp); conf.sheetAt = Date.now(); if (sheetInfo.took) toast(`시트에서 고친 ${sheetInfo.took}개를 넣었습니다.`); }
  catch (e) { if (e instanceof AuthError) throw e; console.error(e); sheetInfo = { errors: 0, problem: `시트를 맞추지 못했습니다 (${e.status || e.message || e})` }; }
  LS.set('conf', conf);
}
let running = null, again = false, state = 'idle';
function sync() {
  if (running) { again = true; return running; }
  running = (async () => {
    if (!G.token()) { status(); return; }
    status('busy');
    try {
      await G.ready();
      const d = await G.req(`drive/v3/files/${conf.dataId}?alt=media`);
      if (Array.isArray(d.rows)) {
        base = d; const done = new Set(d.done || []); events = events.filter(e => !done.has(e.id));
        LS.set('data', d); LS.set('events', events);
      }
      build(); await syncSheet();
      const body = JSON.stringify({ v: 1, events });
      if (body !== sent) { await G.req(`upload/drive/v3/files/${conf.mineId}?uploadType=media&fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body }); sent = body; LS.set('sent', sent); }
      conf.at = Date.now(); LS.set('conf', conf); status('ok'); build(); if (!$('#dlg').open && document.activeElement?.type !== 'search') draw();
    } catch (e) {
      if (e.status === 404) { conf.folder = conf.dataId = conf.mineId = ''; LS.set('conf', conf); }
      status(e instanceof AuthError ? '' : navigator.onLine ? 'err' : 'off');
    }
  })().finally(() => { running = null; if (again) { again = false; sync(); } });
  return running;
}
function status(s) {
  if (s !== undefined) state = s; const on = !!G.token();
  $('#dot').className = 'dot ' + (state === 'busy' ? 'busy' : state === 'err' ? 'err' : on && state === 'ok' ? 'ok' : '');
  $('#syncText').textContent = state === 'busy' ? '맞추는 중' : state === 'off' ? '인터넷 없음' : state === 'err' ? '다시 누르기' : on ? '연결됨' : '연결하기';
  $('#banner').hidden = on || state === 'busy';
  $('#bannerTitle').textContent = conf.linked ? '다시 연결해 주세요' : '구글 드라이브 연결';
  $('#bannerText').textContent = conf.linked ? '시간이 지나 연결이 끊겼습니다. 적은 것은 폰에 남아 있습니다.' : '플래너에서 쓰는 구글 계정으로 연결하면 가계부가 보입니다.';
}
async function connect() {
  try { if (!G.token()) await G.login(); await sync(); } catch (e) { toast(e.message); status(); }
}

/* ---------- 창 ---------- */
const dlg = $('#dlg');
dlg.onclick = e => { if (e.target === dlg) dlg.close(); };
function form(title, fields, buttons) {
  dlg.replaceChildren(); el(dlg, 'h2', '', title); const F = {};
  for (const [k, name, type, val, o = {}] of fields) {
    if (type === 'check') { const l = el(dlg, 'label', 'check'); F[k] = el(l, 'input', '', null, { type: 'checkbox' }); F[k].checked = val; el(l, 'span', '', name); continue; }
    const l = el(dlg, 'label', 'field'); el(l, 'span', '', name);
    if (type === 'select') { F[k] = el(l, 'select'); for (const x of o.list) el(F[k], 'option', '', o.names?.[x] || x || '모름', { value: x }); F[k].value = val; }
    else {
      F[k] = el(l, 'input', type === 'money' ? 'money' : '', null, { type: type === 'money' ? 'text' : type, autocomplete: 'off', ...(o.ph ? { placeholder: o.ph } : {}), ...(o.attr || {}) }); F[k].value = val;
      if (type === 'money') { F[k].inputMode = 'numeric'; F[k].oninput = () => { const neg = F[k].value.trim().startsWith('-') ? '-' : '', n = F[k].value.replace(/\D/g, '').slice(0, 9); F[k].value = n ? neg + (+n).toLocaleString('ko-KR') : neg; }; }
    }
    if (o.pick) { const d = el(l, 'datalist', '', null, { id: 'dl-' + k }); for (const x of o.pick) el(d, 'option', '', null, { value: x }); F[k].setAttribute('list', 'dl-' + k); }
    if (o.help) el(l, 'small', '', o.help);
  }
  const bar = el(dlg, 'div', 'bar');
  for (const [t, cls, fn] of buttons) { const b = btn(bar, cls, t, () => fn(F, b)); }
  btn(bar, '', '닫기', () => dlg.close()); dlg.showModal(); dlg.scrollTop = 0; return F;
}
const money = i => { const n = Number(i.value.replace(/,/g, '')); return i.value.trim() && Number.isInteger(n) && n !== 0 ? n : null; };
const cnum = n => n ? n.toLocaleString('ko-KR') : '';
const PAY = p => [...new Set([...(p === undefined ? [] : [p]), '현금', '계좌이체', '카드', '자동이체'])];

function edit(r, day) {
  const F = form(r ? '내역 고치기' : '쓴 돈 적기', [
    ['w', '금액', 'money', r ? cnum(r.w) : '', { ph: '예: 5,000' }], ['s', '어디에 썼나요', 'text', r ? r.s : '', { ph: '예: 붕어빵' }],
    ['c', '항목', 'select', r ? r.c : LS.get('cat', '식사'), { list: S.cats }], ['d', '날짜', 'date', r ? r.d : day || today()],
    ['p', '결제 방법', 'select', r ? r.p : '현금', { list: PAY(r?.p) }], ['m', '메모', 'text', r ? r.m : '', { ph: '안 적어도 됩니다' }]
  ], [['저장', 'primary grow', f => {
    const w = money(f.w); if (w === null) { toast('금액을 적어 주세요.'); f.w.focus(); return; }
    if (!/^\d{4}-\d\d-\d\d$/.test(f.d.value)) return toast('날짜를 골라 주세요.');
    const v = { d: f.d.value, s: f.s.value.trim(), c: f.c.value, w, p: f.p.value, m: f.m.value.trim() }; dlg.close();
    if (!r) { LS.set('cat', v.c); ym = v.d.slice(0, 7); put({ type: 'add', k: 'p' + uid(), v }); return toast(`${won(w)} 적었습니다.`); }
    const x = Object.fromEntries(Object.entries(v).filter(([k, q]) => q !== r[k])); if (Object.keys(x).length) { put({ type: 'edit', k: r.k, v: x }); toast('고쳤습니다.'); }
  }], ...(r ? [['지우기', 'danger', (f, b) => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '정말 지울까요?'; return; }
    dlg.close(); put({ type: 'del', k: r.k }); toast('지웠습니다. 합계에서도 빠졌습니다.', '되돌리기', () => put(/^[pm]/.test(r.k) ? { type: 'add', k: r.k[0] === 'p' ? r.k : 'p' + uid(), v: { d: r.d, s: r.s, c: r.c, w: r.w, p: r.p, m: r.m } } : { type: 'undel', k: r.k }));   // 직접 적은 것은 노트북에서 아주 지워지므로 다시 넣는다
  }]] : [])]);
  if (r) { const p = el(null, 'p', 'muted small', `${r.b}${r.h ? ' · ' + r.h : ''}. 취소된 결제는 "지우기"를 누르면 합계에서 빠집니다.`); dlg.querySelector('h2').after(p); }
  else setTimeout(() => F.w.focus(), 60);
}
function editFix(f) {
  const now = today().slice(0, 7), F = form(f ? '고정비 고치기' : '고정비 추가', [
    ['n', '이름', 'text', f ? f.n : '', { ph: '예: 인터넷 요금' }], ['w', '한 달 금액', 'money', f ? cnum(f.w) : ''],
    ['day', '매달 며칠', 'number', f ? f.day : 1, { attr: { min: 1, max: 31, inputmode: 'numeric' } }], ['c', '항목', 'select', f ? f.c : '통신·구독', { list: S.cats }],
    ['p', '결제 방법', 'select', f ? f.p : '자동이체', { list: PAY(f?.p) }], ['from', '시작한 달', 'month', f ? f.from : now], ['to', '끝나는 달', 'month', f ? f.to : '', { help: '계속 나가면 비워 두세요.' }],
    ['m', '메모', 'text', f ? f.m : ''], ['sms', '결제 문자가 와서 내역에 이미 들어 있음 (두 번 더하지 않음)', 'check', f ? f.sms : false]
  ], [['저장', 'primary grow', x => {
    const w = money(x.w), day = +x.day.value; if (!x.n.value.trim()) return toast('이름을 적어 주세요.'); if (w === null) return toast('금액을 적어 주세요.');
    if (!(Number.isInteger(day) && day >= 1 && day <= 31)) return toast('날짜는 1부터 31 사이로 적어 주세요.');
    const M = /^20\d\d-(0[1-9]|1[0-2])$/; if (!M.test(x.from.value) || x.to.value && !M.test(x.to.value)) return toast('달은 2027-01처럼 적어 주세요.');
    if (x.to.value && x.to.value < x.from.value) return toast('끝나는 달이 시작한 달보다 빠릅니다.');
    const v = { n: x.n.value.trim(), c: x.c.value, w, day, p: x.p.value, from: x.from.value, to: x.to.value, m: x.m.value.trim(), sms: x.sms.checked, chk: false }; dlg.close();
    if (f && w !== f.w && !f.chk && v.from === f.from && v.from < now && (!v.to || v.to >= now)) {   // 금액이 바뀌면 지난달까지는 옛 금액을 남긴다
      const { k, ...old } = f; put({ type: 'fix', k, v: { ...old, to: shift(now, -1) } }, { type: 'fix', k: 'f' + uid(), v: { ...v, from: now } }); return toast('이번 달부터 새 금액으로 바꿨습니다.');
    }
    put({ type: 'fix', k: f ? f.k : 'f' + uid(), v }); toast('저장했습니다.');
  }], ...(f ? [['지우기', 'danger', (x, b) => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '정말 지울까요?'; return; }
    dlg.close(); const { k, ...v } = f; put({ type: 'fixdel', k }); toast('지웠습니다.', '되돌리기', () => put({ type: 'fix', k, v }));
  }]] : [])]);
  if (f?.chk) dlg.querySelector('h2').after(el(null, 'p', 'muted small', '예전 자료에서 가져온 금액입니다. 맞으면 저장을 누르세요. "확인 필요" 표시가 없어집니다.'));
  if (!f) setTimeout(() => F.n.focus(), 60);
}

function editCar(r, km) {
  const only = km || r?.n === KM, mine = cars(), F = form(only ? '주행거리 적기' : r ? '자동차 기록 고치기' : '자동차 기록 적기', [
    ...(only ? [] : [['n', '무엇을 했나요', 'text', r ? r.n : '', { ph: '예: 엔진오일', pick: [...new Set([...JOBS, ...S.car.map(x => x.n).filter(x => x !== KM)])] }]]),
    ['car', '어느 차', 'text', r ? r.car : carPick || (mine.length === 1 ? mine[0] : ''), { ph: '예: 내 차', pick: mine }], ['d', '날짜', 'date', r ? r.d : today()],
    ['km', '계기판 주행거리 (km)', 'money', r ? cnum(r.km) : '', { ph: only ? '예: 85,000' : '몰라도 됩니다' }],
    ...(only ? [] : [['w', '낸 돈', 'money', r ? cnum(r.w) : '', { ph: '몰라도 됩니다' }], ['s', '어디서', 'text', r ? r.s : '', { ph: '예: 동네 정비소' }],
      ['nd', '다음에 할 날짜', 'date', r ? r.nd : ''], ['nk', '다음에 할 주행거리 (km)', 'money', r ? cnum(r.nk) : '', { ph: '안 적어도 됩니다' }]]),
    ['m', '메모', 'text', r ? r.m : ''], ...(r || only ? [] : [['cash', '카드 문자가 오지 않는 돈이라 내역에도 넣기', 'check', false]])
  ], [['저장', 'primary grow', f => {
    const n = i => i ? Number(i.value.replace(/\D/g, '')) || 0 : 0, t = i => i ? i.value.trim() : '', D = /^\d{4}-\d\d-\d\d$/;
    const v = { d: f.d.value, n: only ? KM : t(f.n), car: t(f.car), km: n(f.km), w: n(f.w), s: t(f.s), nd: f.nd ? f.nd.value : '', nk: n(f.nk), m: t(f.m), chk: false };
    if (!v.n) return toast('무엇을 했는지 적어 주세요.'); if (only && !v.km) return toast('주행거리를 적어 주세요.'); if (!D.test(v.d)) return toast('날짜를 골라 주세요.'); if (f.cash?.checked && !v.w) return toast('낸 돈을 적어 주세요.');
    dlg.close(); const L = [{ type: 'car', k: r ? r.k : 'c' + uid(), v }];
    if (f.cash?.checked) L.push({ type: 'add', k: 'p' + uid(), v: { d: v.d, s: v.s || v.n, c: '자동차·주차', w: v.w, p: '현금', m: [v.car, v.n].filter(Boolean).join(' ') } });
    put(...L); toast('저장했습니다.');
  }], ...(r ? [['지우기', 'danger', (f, b) => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '정말 지울까요?'; return; }
    dlg.close(); const { k, ...v } = r; put({ type: 'cardel', k }); toast('지웠습니다.', '되돌리기', () => put({ type: 'car', k, v }));
  }]] : [])]);
  if (F.nd) { const q = el(F.nd.parentNode, 'span', 'quick'); for (const [t, m] of [['6개월 뒤', 6], ['1년 뒤', 12], ['2년 뒤', 24]]) btn(q, '', t, () => { const a = (F.d.value || today()), y = shift(a.slice(0, 7), m), last = new Date(+y.slice(0, 4), +y.slice(5), 0).getDate(); F.nd.value = `${y}-${pad(Math.min(+a.slice(8), last))}`; }); }
  if (r?.chk) dlg.querySelector('h2').after(el(null, 'p', 'muted small', '문자를 보고 넣은 기록입니다. 맞게 고친 뒤 저장을 누르면 "확인 필요" 표시가 없어집니다.'));
}

function editPlan(p, t) {
  t = p ? p.t : t; const out = t === 'out', F = form(p ? (out ? '낼 돈 고치기' : '받을 돈 고치기') : out ? '낼 돈 적기' : '받을 돈 적기', [
    ['n', out ? '무슨 돈인가요' : '무슨 보험금(돈)인가요', 'text', p ? p.n : '', { ph: out ? '예: 여행 잔금' : '예: 허리 치료 실손' }], ['w', out ? '금액' : '받을 금액(짐작)', 'money', p ? cnum(p.w) : '', { ph: '몰라도 됩니다' }],
    ['by', out ? '어디에' : '어디서 (보험사)', 'text', p ? p.by : '', { pick: [...new Set(S.plan.map(x => x.by).filter(Boolean))] }], ['d', out ? '언제까지' : '진료일이나 생긴 날', 'date', p ? p.d : out ? today() : ''],
    ...(out ? [] : [['kd', '병원 종류 (2세대 실손일 때)', 'select', p?.kd || '', { list: Object.keys(Claim.names), names: Claim.names }], ['ds', '도수치료', 'check', !!p?.ds], ...(p?.rows.length ? [] : [['pd', '낸 병원비 (한 번 진료받은 금액)', 'money', p ? cnum(p.pd) : '', { ph: '예: 96,700' }]])]),
    ...(out ? [['rep', '해마다 내는 돈', 'check', p ? p.rep : false]] : [['st', '상태', 'select', p ? p.st : 'todo', { list: Object.keys(ST), names: ST }], ['on', '신청한 날이나 받은 날', 'date', p ? p.on : ''], ['got', '실제로 받은 돈', 'money', p ? cnum(p.got) : '', { ph: '받은 뒤에 적으세요' }]]),
    ['m', '메모', 'text', p ? p.m : '']
  ], [['저장', 'primary grow', f => save(f)], ...(p && out && p.st === 'todo' ? [['냈어요', '', f => paid(f)]] : []), ...(p ? [['지우기', 'danger', (f, b) => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '정말 지울까요?'; return; }
    dlg.close(); const { k, ...v } = p; put({ type: 'plandel', k }); toast('지웠습니다.', '되돌리기', () => put({ type: 'plan', k, v }));
  }]] : [])]);
  const n = i => i ? Number(i.value.replace(/\D/g, '')) || 0 : 0;
  const read = f => ({ ...(X ? X.read() : {}), t, n: f.n.value.trim(), by: f.by.value.trim(), d: f.d.value, w: n(f.w), got: n(f.got), st: out ? p ? p.st : 'todo' : f.st.value, on: out ? p ? p.on : '' : f.on.value, rep: out ? f.rep.checked : false, rows: p ? p.rows : [], m: f.m.value.trim(), chk: false });
  function save(f) {
    const v = read(f); if (X) { const e = X.error(); if (e) return toast(e); const c = calcOf({ ...v, k: p?.k }, S.plan); if (c?.V.length) v.w = c.est; } if (!v.n) return toast('무슨 돈인지 적어 주세요.'); if (v.rep && !v.d) return toast('해마다 내는 돈은 날짜를 골라 주세요.');
    if ((v.st === 'sent' || v.st === 'got') && !v.on) v.on = today(); dlg.close(); const k = p ? p.k : 's' + uid(); put({ type: 'plan', k, v }); const no = failed({ ...v, k }); toast(no ? `받을 돈이 없어 "안 됨(${no})"으로 표시했습니다. "끝난 것"에 있습니다.` : '저장했습니다.');
  }
  function paid(f) {
    const v = read(f); if (!v.n) return toast('무슨 돈인지 적어 주세요.');
    const L = [{ type: 'plan', k: p.k, v: { ...v, st: 'done', on: today() } }]; if (v.rep && v.d) L.push({ type: 'plan', k: 's' + uid(), v: { ...v, d: addYear(v.d, 1) } });
    dlg.close(); put(...L); toast(v.rep ? '냈다고 적었습니다. 내년 것도 만들었습니다.' : '냈다고 적었습니다.', v.w ? '내역에도 넣기' : undefined, () => { put({ type: 'add', k: 'p' + uid(), v: { d: today(), s: v.by || v.n, c: S.cats.includes('기타') ? '기타' : S.cats[0], w: v.w, p: '계좌이체', m: v.n } }); toast('내역에도 넣었습니다. 카드 문자가 오는 결제라면 지워 주세요.'); });
  }
  const X = out ? null : claimBox(F, p, () => read(F)); X?.show();
  if (p?.rows.length) { const R = S.rows.filter(r => p.rows.includes(r.k)); dlg.querySelector('h2').after(el(null, 'p', 'muted small', `묶은 병원비 ${R.length}건, 낸 돈 ${won(sum(R))}: ` + R.map(r => `${r.d} ${r.s} ${won(r.w)}`).join(', '))); }
}
/* 받을 돈 창에 붙는 부분: 예상 보험금, 비급여, 필요 서류 */
function claimBox(F, p, read) {
  const box = el(null, 'div', 'claim'), pay = el(box, 'div', 'pay'), N = Claim.nonPay(p?.np), R = p ? rowsOf(p) : [], V = R.length ? Claim.visits({ kd: 'clinic' }, R).filter(v => v.kd !== 'pharm') : [{ ids: [] }];
  const np = el(box, 'details', 'np'), sm = el(np, 'summary', '', '비급여 금액 적기'); el(np, 'p', 'muted small', '세부내역서에 나온 비급여입니다. 없으면 0, 모르면 비워 두세요.'); const I = [];
  for (const v of V) {
    const l = el(np, 'label', 'pickrow'); el(l, 'span', 'what', v.d ? `${v.d} · ${won(v.paid)} 중` : '비급여'); const i = el(l, 'input', 'npin', null, { type: 'text', inputmode: 'numeric', placeholder: '모름', autocomplete: 'off' });
    const own = v.ids.filter(k => k in N.each), n = own.length ? own.reduce((a, k) => a + N.each[k], 0) : V.length === 1 ? N.all : null; i.value = n === null ? '' : n.toLocaleString('ko-KR');
    i.oninput = () => { const s = i.value.replace(/\D/g, '').slice(0, 9); i.value = s ? (+s).toLocaleString('ko-KR') : ''; }; I.push([i, v]);
  }
  np.open = V.length <= 3 || I.some(([i]) => i.value);
  const dh = el(box, 'h3', '', '필요 서류'), dn = el(box, 'p', 'muted small'), D = {}, K = Claim.links(p?.dl), has = Claim.got(p?.dc);
  for (const [k, name] of Object.entries(Claim.DOCS)) {
    const w = el(box, 'div', 'doc'), r = el(w, 'div', 'pickrow'), l = el(r, 'label', 'what docname'), c = el(l, 'input', '', null, { type: 'checkbox' }), t = el(l, 'span', '', name), tag = el(t, 'em', 'tag'); c.checked = has.includes(k);
    const go = el(r, 'a', 'open', '사진 보기', { target: '_blank', rel: 'noopener' }), b = btn(r, 'ghost linkbtn', '', () => { a.hidden = !a.hidden; if (!a.hidden) a.focus(); }), a = el(w, 'input', '', null, { type: 'url', placeholder: '사진 링크 붙여넣기 (https://...)', 'aria-label': `${name} 사진 링크`, autocomplete: 'off' }); a.value = K[k] || ''; a.hidden = true;
    D[k] = { c, tag, a, go, b, name, w };
  }
  const wl = F.w.closest('label'), dsl = F.ds.closest('label'); (F.pd ? F.pd.closest('label') : dsl).after(box);
  const X = {
    read() {
      const m = I.filter(([i]) => i.value).map(([i, v]) => [v.ids[0], Number(i.value.replace(/\D/g, ''))]), one = V.length === 1;
      return { kd: F.kd.value, ds: F.ds.checked && !['', 'pharm'].includes(F.kd.value), pd: F.pd ? Number(F.pd.value.replace(/\D/g, '')) || 0 : 0, np: !m.length ? (N.all !== null && !one ? String(N.all) : '') : one ? String(m[0][1]) : m.map(x => x.join('=')).join(','),
        dc: Object.keys(D).filter(k => D[k].c.checked).join(','), dl: Object.keys(D).filter(k => D[k].a.value.trim()).map(k => `${k}=${D[k].a.value.trim()}`).join(' ') };
    },
    error() { const k = Object.keys(D).find(k => D[k].a.value.trim() && !Claim.okLink(D[k].a.value.trim())); if (k) { D[k].a.hidden = false; D[k].a.focus(); return `${D[k].name} 링크는 https://로 시작하는 주소여야 합니다.`; } return ''; }
  };
  function show() {
    const v = { ...read(), k: p?.k }, c = calcOf(v, S.plan), q = Claim.papers(v, c), real = !!v.kd, drug = v.kd === 'pharm'; wl.hidden = !!c?.V.length; dsl.hidden = !real || drug; if (F.pd) F.pd.closest('label').hidden = !real; np.hidden = !real || drug;
    pay.replaceChildren(); const d = R.map(r => r.d).sort()[0] || v.d, L = (real || insured(v)) && d && v.st === 'todo' ? limit(d) : null;
    if (c?.V.length) {
      el(pay, 'span', 'muted small', c.upto ? '예상 보험금 (많아야)' : '예상 보험금'); el(pay, 'strong', '', c.est ? won(c.est) : `안 됨 (${c.why})`);
      if (c.V.length === 1) { const x = c.V[0]; if (c.est) el(pay, 'span', 'small', `낸 돈 ${won(x.paid)}${x.cut ? ` - 비급여 ${won(x.cut)}` : ''} - 공제 ${won(x.ded)}${x.capped ? `, 한도 ${won(x.max)}까지` : ''}`); }
      else el(pay, 'span', 'small', `${c.V.length}번 가서 낸 돈 ${won(c.total)}, 받을 수 있는 방문 ${c.V.filter(x => x.pay).length}번`);
      const no = c.V.filter(x => x.why); if (c.est && no.length) el(pay, 'span', 'small', `안 됨: ${no.slice(0, 6).map(x => `${+x.d.slice(5, 7)}/${+x.d.slice(8)} ${x.why}`).join(', ')}${no.length > 6 ? ` 외 ${no.length - 6}번` : ''}`);
      if (c.upto) el(pay, 'span', 'small', '비급여는 받을 수 없는 진료입니다. 비급여 금액을 적으면 정확해집니다.');
      const nth = Math.max(0, ...c.V.map(x => x.nth || 0)); if (nth) el(pay, 'span', 'small', `도수치료 그해 ${nth}번째 (연 ${Claim.TIMES}번까지, 앱에 적은 것만 셉니다)`);
      if (/정신/.test(v.n)) el(pay, 'span', 'small', '정신과 진료는 약관에서 빠져 있어 안 나올 수 있습니다.');
      el(pay, 'span', 'muted small', '짐작한 금액입니다. 실제 금액은 보험사가 정합니다.');
    } else if (real) el(pay, 'span', 'small', '낸 병원비를 적으면 예상 보험금이 나옵니다.');
    if (L) el(pay, 'span', 'small' + (L.old ? ' hot' : ''), `${L.old && L.left >= 0 ? '진료받고 1년이 지났습니다. ' : ''}${L.text}${L.left >= 0 && L.left <= 90 ? ` (${L.end})` : ''}`);
    pay.hidden = !pay.childNodes.length; const must = q.need.filter(x => x !== 'code');
    dn.textContent = !real ? '무엇이 필요한지는 보험사에 확인하세요. 받은 서류에 체크하세요.' : q.miss.length ? '받은 서류에 체크하세요.' : '필요한 서류를 다 모았습니다.';
    for (const [k, x] of Object.entries(D)) {
      const code = ['rx', 'cert'].includes(k) && q.need.includes('code'), t = must.includes(k) ? '필요' : code ? '둘 중 하나 필요' : q.maybe.includes(k) ? '비급여 있으면 필요' : ''; x.tag.textContent = t; x.tag.hidden = !t; x.w.classList.toggle('dim', real && !t && !x.c.checked && !x.a.value);
      const u = x.a.value.trim(), ok = Claim.okLink(u); x.go.hidden = !ok; if (ok) x.go.href = u; x.b.textContent = u ? '링크 고치기' : '사진 링크';
    }
  }
  dlg.oninput = dlg.onchange = show; dlg.addEventListener('close', () => { dlg.oninput = dlg.onchange = null; }, { once: true }); X.show = show; return X;
}
function claim(name, R) {
  dlg.replaceChildren(); el(dlg, 'h2', '', name); el(dlg, 'p', 'muted small', '같이 표시할 것을 고르세요. 고른 것은 한 묶음이 됩니다. 도수치료는 다른 진료와 따로 묶어 주세요.'); const L = [], day = {}; for (const r of R) day[r.d] = (day[r.d] || 0) + r.w;
  const kf = el(dlg, 'label', 'field'); el(kf, 'span', '', '병원 종류 (2세대 실손일 때)'); const kd = el(kf, 'select'); for (const [k, v] of Object.entries(Claim.names)) el(kd, 'option', '', v, { value: k }); kd.value = Claim.guess(name);
  const dl = el(dlg, 'label', 'check'), ds = el(dl, 'input', '', null, { type: 'checkbox' }); el(dl, 'span', '', '도수치료'); const est = el(dlg, 'p', 'small');
  const all = btn(dlg, 'ghost', '모두 고르기 / 빼기', () => { const on = L.some(([i]) => !i.checked); for (const [i] of L) i.checked = on; }); all.style.paddingLeft = 0;
  for (const r of R) { const l = el(dlg, 'label', 'pickrow'), i = el(l, 'input', '', null, { type: 'checkbox' }); i.checked = true; const w = el(l, 'span', 'what', r.d), no = el(w, 'em', 'tag', '안 됨(공제 미만)'); el(l, 'span', 'num', won(r.w)); L.push([i, r, no]); }
  const pack = P => ({ t: 'in', n: name, by: by.value.trim(), d: P.map(r => r.d).sort()[0] || '', w: 0, got: 0, st: st.value, on: st.value === 'sent' ? today() : '', rep: false, rows: P.map(r => r.k), m: '', chk: false, kd: kd.value, ds: ds.checked && !['', 'pharm'].includes(kd.value), pd: 0, np: '', dc: '', dl: '' });
  function show() {
    for (const [, r, no] of L) no.hidden = !kd.value || !Claim.low(kd.value, day[r.d]); dl.hidden = ['', 'pharm'].includes(kd.value);
    const c = calcOf(pack(L.filter(([i]) => i.checked).map(([, r]) => r))); est.textContent = !c || !c.V.length ? '' : c.est ? `고른 것의 예상 보험금: ${c.upto ? '많아야 ' : ''}${won(c.est)}` : `고른 것은 안 됨 (${c.why})`;
  }
  const f = el(dlg, 'label', 'field'); el(f, 'span', '', '보험사'); const by = el(f, 'input', '', null, { type: 'text', placeholder: '몰라도 됩니다' }); by.value = LS.get('by', '');
  const g = el(dlg, 'label', 'field'); el(g, 'span', '', '어떻게 됐나요'); const st = el(g, 'select'); for (const [k, v] of [['todo', '이제 신청할 것'], ['sent', '신청했음'], ['got', '이미 받았음'], ['none', '신청 안 함 (보험이 안 됨)']]) el(st, 'option', '', v, { value: k });
  const bar = el(dlg, 'div', 'bar'); btn(bar, 'primary grow', '저장', () => {
    const P = L.filter(([i]) => i.checked).map(([, r]) => r); if (!P.length) return toast('하나 이상 골라 주세요.'); const b = by.value.trim(); LS.set('by', b); dlg.close();
    const E = []; for (let i = 0; i < P.length; i += 100) { const v = pack(P.slice(i, i + 100)), c = calcOf(v); if (c) v.w = c.est; E.push({ type: 'plan', k: 's' + uid(), v }); }
    put(...E); toast(`${P.length}건을 "${ST[st.value]}"으로 표시했습니다.` + (st.value === 'todo' ? ' 누르면 필요 서류가 나옵니다.' : ''));
  }); btn(bar, '', '닫기', () => dlg.close());
  if (L.some(([, r]) => !Claim.low(kd.value, day[r.d]))) for (const [i, r] of L) i.checked = !Claim.low(kd.value, day[r.d]);
  dlg.oninput = dlg.onchange = show; dlg.addEventListener('close', () => { dlg.oninput = dlg.onchange = null; }, { once: true }); all.addEventListener('click', show); show(); dlg.showModal(); dlg.scrollTop = 0;
}

/* ---------- 화면 ---------- */
let showLow = false, showEnd = false, carPick = '', view = 'list', ym = today().slice(0, 7), pick = null, find = '', dayPick = null;
const V = $('#view'), TITLE = { list: '내역', cal: '달력', fix: '고정비', plan: '돈 일정', car: '자동차', stat: '통계', set: '설정' };
function go(v) { view = v; pick = null; find = ''; dayPick = null; draw(); scrollTo(0, 0); }
function monthHead(year) {
  const h = el(V, 'div', 'mhead'), n = year ? 12 : 1, mv = d => { ym = shift(ym, d); pick = null; dayPick = null; draw(); };
  btn(h, 'icon', '‹', () => mv(-n), year ? '지난해' : '지난달'); el(h, 'h2', '', year ? `${ym.slice(0, 4)}년` : `${ym.slice(0, 4)}년 ${+ym.slice(5)}월`); btn(h, 'icon', '›', () => mv(n), year ? '다음 해' : '다음 달');
}
function rowBtn(box, r, withDay) {
  const b = btn(box, 'row', '', () => edit(r)); el(b, 'i', '', icon(r.c), { 'aria-hidden': 'true' });
  const t = el(b, 'span', 'what'); el(t, 'span', 'shop', r.s || '(이름 없음)'); el(t, 'span', 'sub', [withDay && `${+r.d.slice(8)}일`, r.c, r.p, r.m].filter(Boolean).join(' · ')); el(b, 'span', 'num', won(r.w));
}
const dayName = d => { const x = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)); return `${+d.slice(5, 7)}월 ${+d.slice(8)}일 (${'일월화수목금토'[x.getDay()]})`; };
function catBars(box, rows, fn) {
  const c = {}; for (const r of rows) c[r.c] = (c[r.c] || 0) + r.w; const L = Object.entries(c).sort((a, b) => b[1] - a[1]), mx = L.length ? L[0][1] : 0;
  for (const [k, v] of L) bar(box, `${icon(k)} ${k}`, v, mx, () => fn(k), pick === k);
}
function bar(box, name, v, mx, fn, on) {
  const b = btn(box, 'barrow' + (on ? ' on' : ''), '', fn), t = el(b, 'span', 'barname'); el(t, 'span', '', name); el(t, 'span', 'num', won(v));
  el(el(b, 'span', 'track'), 'span', 'fill').style.width = Math.max(0, Math.min(100, mx ? v / mx * 100 : 0)) + '%';
}
function dueRow(box, { r, days, left, late, soon }) {
  const b = btn(box, 'row', '', () => editCar(r)), t = el(b, 'span', 'what'), s = el(t, 'span', 'shop', r.n); if (r.chk) el(s, 'em', 'tag', '확인 필요');
  el(t, 'span', 'sub', [r.car, r.m].filter(Boolean).join(' · ')); const q = el(b, 'span', 'due' + (late ? ' late' : soon ? ' soon' : ''));
  if (r.nd) { el(q, 'b', '', days < 0 ? `${-days}일 지남` : days === 0 ? '오늘' : `${days}일 남음`); el(q, 'span', '', r.nd); }
  if (r.nk) { if (left !== null) el(q, 'b', '', left > 0 ? `${left.toLocaleString('ko-KR')}km 남음` : `${(-left).toLocaleString('ko-KR')}km 지남`); el(q, 'span', '', `${r.nk.toLocaleString('ko-KR')}km에`); }
}
function outRow(box, x) {
  const n = x.d ? daysTo(x.d) : null, b = btn(box, 'row', '', x.go), t = el(b, 'span', 'what'), s = el(t, 'span', 'shop', x.n); if (x.chk) el(s, 'em', 'tag', '확인 필요'); el(t, 'span', 'sub', [x.d ? `${+x.d.slice(5, 7)}월 ${+x.d.slice(8)}일` + (x.d.slice(0, 4) === today().slice(0, 4) ? '' : ` (${x.d.slice(0, 4)}년)`) : '날짜 모름', x.sub].filter(Boolean).join(' · '));
  const q = el(b, 'span', 'due' + (n !== null && n < 0 ? ' late' : n !== null && n <= 7 ? ' soon' : '')); if (x.w) el(q, 'span', 'num', won(x.w)); if (n !== null) el(q, 'b', '', n < 0 ? `${-n}일 지남` : n === 0 ? '오늘' : `${n}일 남음`);
}
const Views = {
  plan() {
    const O = outs(), near = O.filter(x => x.d && daysTo(x.d) <= 31), far = O.filter(x => !near.includes(x)), c = el(V, 'section', 'card total'); el(c, 'span', 'muted small', '앞으로 한 달 안에 나갈 돈'); el(c, 'strong', '', won(near.reduce((a, x) => a + x.w, 0)));
    if (near.some(x => !x.w)) el(c, 'span', 'small muted', '금액을 모르는 것은 더하지 않았습니다.');
    const a = el(V, 'section', 'card'); el(a, 'h3', '', '낼 돈'); btn(a, 'wide', '+ 낼 돈 적기', () => editPlan(null, 'out')); for (const x of near) outRow(a, x); if (far.length) { el(el(a, 'div', 'dhead'), 'span', '', '그 뒤에 낼 돈, 날짜 모르는 돈'); for (const x of far) outRow(a, x); }
    const I = S.plan.filter(p => p.t === 'in' && p.st !== 'none'), open = I.filter(p => p.st === 'todo' && !failed(p) || p.st === 'sent'), got = I.filter(p => p.st === 'got' && p.on.startsWith(today().slice(0, 4))).reduce((x, p) => x + p.got, 0);
    const b = el(V, 'section', 'card'); el(b, 'h3', '', '받을 돈, 보험금'); if (got) el(b, 'p', 'small', `올해 받은 돈 ${won(got)}`); btn(b, 'wide', '+ 받을 돈 적기', () => editPlan(null, 'in'));
    const E1 = open.reduce((a, p) => a + (S.calc.get(p.k)?.est || p.w), 0); if (E1) el(b, 'p', 'small', `기다리는 돈 ${won(E1)}쯤`);
    const inRow = p => { const r = btn(b, 'row', '', () => editPlan(p)), t = el(r, 'span', 'what'), s = el(t, 'span', 'shop', p.n); const c = S.calc.get(p.k), q0 = Claim.papers(p, c), lim = p.st === 'todo' && insured(p) ? limit(firstDay(p)) : null; if (p.chk) el(s, 'em', 'tag', '확인 필요'); if (lim?.old) el(s, 'em', 'tag hot', lim.left < 0 ? '기한 지남' : '1년 지남'); el(t, 'span', 'sub', [p.by, p.d, p.rows.length && `병원비 ${p.rows.length}건`, q0.need.length && `서류 ${q0.need.length - q0.miss.length}/${q0.need.length}`, lim?.text, p.m].filter(Boolean).join(' · ')); const q = el(r, 'span', 'due' + (p.st === 'todo' ? ' late' : ' soon')); el(q, 'b', '', ST[p.st]); if (p.got || expect(c) || p.w) el(q, 'span', 'num', p.got ? won(p.got) : expect(c) || won(p.w)); };
    for (const p of open) inRow(p); if (!open.length) el(b, 'p', 'empty', '기다리는 돈이 없습니다.');
    const U = unclaimed(), u = el(V, 'section', 'card'); el(u, 'h3', '', '보험금 확인 안 한 병원비'); el(u, 'p', 'muted small', '병원을 눌러 신청했는지 표시하세요. 보험이 안 되는 진료도 섞여 있습니다. 청구 기한은 진료받고 2년입니다.');
    if (!U.ok.length) el(u, 'p', 'empty', '모두 확인했습니다.');
    const uRow = (box, [n, R], no) => {
      const r = btn(box, 'row', '', () => claim(n, R)), t = el(r, 'span', 'what'), s = el(t, 'span', 'shop', n), old = R.map(x => x.d).sort()[0], L = limit(old), k = R.filter(x => limit(x.d).old).length;
      if (k && !no) el(s, 'em', 'tag hot', k === R.length ? '1년 지남' : `${k}건 1년 지남`); el(t, 'span', 'sub', no ? `${R.length}건 · 안 됨(공제 미만)` : `${R.length}건 · ${old}부터 · ` + (L.left <= 90 ? `가장 오래된 것 ${L.left}일 남음` : `첫 기한 ${L.end}`)); el(r, 'span', 'num', won(sum(R)));
    };
    for (const x of U.ok) uRow(u, x);
    if (U.low.length) { const n = U.low.reduce((a, x) => a + x[1].length, 0); btn(u, 'wide lowbtn', showLow ? '안 됨(공제 미만) 접기' : `안 됨(공제 미만) ${n}건 보기`, () => { showLow = !showLow; draw(); }); if (showLow) { el(u, 'p', 'muted small', '한 번에 낸 돈이 공제(약국 8천 원, 의원 1만 원, 병원 1만 5천 원)를 넘지 않아 받을 돈이 없습니다. 병원 종류는 이름으로 짐작했습니다.'); for (const x of U.low) uRow(u, x, true); } }
    const E = [...I.filter(p => !open.includes(p)), ...S.plan.filter(p => p.t === 'out' && p.st === 'done'), ...S.plan.filter(p => p.st === 'none')]; if (!E.length) return;
    const e = el(V, 'section', 'card'); btn(e, 'wide', showEnd ? '끝난 것 접기' : `끝난 것 ${E.length}개 보기`, () => { showEnd = !showEnd; draw(); });
    if (showEnd) for (const p of E) { const r = btn(e, 'row', '', () => editPlan(p)), t = el(r, 'span', 'what'); el(t, 'span', 'shop', p.n); el(t, 'span', 'sub', [p.t === 'out' ? '냄' : failed(p) ? `안 됨(${failed(p)})` : ST[p.st], p.on || p.d, p.by].filter(Boolean).join(' · ')); if (p.got || p.w) el(r, 'span', 'num', won(p.got || p.w)); }
  },
  car() {
    const C = cars(), ok = r => !carPick || r.car === carPick; if (carPick && !C.includes(carPick)) carPick = '';
    if (C.length > 1) { const h = el(V, 'div', 'chips'); for (const c of ['', ...C]) btn(h, c === carPick ? 'on' : '', c || '모든 차', () => { carPick = c; draw(); }); }
    const a = el(V, 'section', 'card'), y = today().slice(0, 4), rows = S.rows.filter(r => r.d.startsWith(y)); el(a, 'h3', '', '다음에 할 일');
    const D = dues().filter(x => ok(x.r)); for (const x of D) dueRow(a, x); if (!D.length) el(a, 'p', 'empty', '기록에 "다음에 할 날짜"를 적으면 여기에 나옵니다.');
    const k = el(V, 'section', 'card'); el(k, 'h3', '', '주행거리'); for (const c of C.filter(c => !carPick || c === carPick)) if (kmOf(c)) { const q = el(k, 'div', 'row flat'); el(q, 'span', 'what', c); el(q, 'span', 'num', kmOf(c).toLocaleString('ko-KR') + 'km'); } btn(k, 'wide', '주행거리 적기', () => editCar(null, true));
    const l = el(V, 'section', 'card'); el(l, 'h3', '', '한 일'); const L = S.car.filter(r => ok(r) && r.n !== KM); if (!L.length) el(l, 'p', 'empty', '아직 기록이 없습니다.');
    for (const r of L) { const b = btn(l, 'row', '', () => editCar(r)), t = el(b, 'span', 'what'), s = el(t, 'span', 'shop', r.n); if (r.chk) el(s, 'em', 'tag', '확인 필요'); el(t, 'span', 'sub', [r.d, r.car, r.km && r.km.toLocaleString('ko-KR') + 'km', r.s, r.m].filter(Boolean).join(' · ')); if (r.w) el(b, 'span', 'num', won(r.w)); }
    const m = el(V, 'section', 'card'); el(m, 'h3', '', `${+y}년 자동차에 쓴 돈`); for (const c of ['기름값', '자동차·주차']) { const q = el(m, 'div', 'row flat'); el(q, 'span', 'what', `${icon(c)} ${c}`); el(q, 'span', 'num', won(sum(rows.filter(r => r.c === c)))); } el(m, 'p', 'muted small', '내역에 있는 돈을 더한 것입니다. 보험료와 세금은 고정비에 따로 있습니다.');
  },
  list() {
    monthHead(); const all = S.rows.filter(r => r.d.startsWith(ym)), F = fixOf(ym).filter(f => !f.sms), a = sum(all), b = sum(F);
    const c = el(V, 'section', 'card total'); el(c, 'span', 'muted small', '쓴 돈'); el(c, 'strong', '', won(a));
    if (b) { const x = btn(c, 'fixline', '', () => go('fix')); el(x, 'span', '', `📌 고정비 ${won(b)}`); el(x, 'b', '', `합치면 ${won(a + b)}`); }
    if (S.budget) { const left = S.budget - a - b; el(el(c, 'span', 'track'), 'span', 'fill' + (left < 0 ? ' over' : '')).style.width = Math.min(100, (a + b) / S.budget * 100) + '%'; el(c, 'span', 'small', left >= 0 ? `예산 ${won(S.budget)} 중 ${won(left)} 남음` : `예산 ${won(S.budget)}보다 ${won(-left)} 더 씀`); }
    if (!all.length) { el(V, 'p', 'empty', S.rows.length ? '이 달에는 적힌 것이 없습니다.' : G.token() ? '노트북에서 자료를 보내는 중입니다. 길면 15분쯤 걸립니다.' : '위의 "연결하기"를 눌러 주세요.'); return; }
    const g = el(V, 'section', 'card'); el(g, 'h3', '', '항목별'); catBars(g, all, k => { pick = pick === k ? null : k; draw(); });
    const l = el(V, 'section', 'card'), h = el(l, 'div', 'lhead'); el(h, 'h3', '', pick || '전체 내역'); if (pick) btn(h, 'ghost', '전체 보기', () => { pick = null; draw(); });
    const q = el(l, 'input', '', null, { type: 'search', placeholder: '가게나 메모 찾기', 'aria-label': '가게나 메모 찾기' }), box = el(l, 'div'); q.value = find;
    const fill = () => {
      box.replaceChildren(); const nz = s => s.toLowerCase().replace(/\s/g, ''); let d = null; const L = all.filter(r => (!pick || r.c === pick) && nz(r.s + r.m).includes(nz(find)));
      if (!L.length) el(box, 'p', 'empty', '찾는 내역이 없습니다.');
      for (const r of L) { if (r.d !== d) { d = r.d; const t = el(box, 'div', 'dhead'); el(t, 'span', '', dayName(d)); el(t, 'span', 'num', won(sum(L.filter(x => x.d === d)))); } rowBtn(box, r); }
    };
    q.oninput = () => { find = q.value; fill(); }; fill();
  },
  cal() {
    monthHead(); const all = S.rows.filter(r => r.d.startsWith(ym)), F = fixOf(ym), O = outs(), y = +ym.slice(0, 4), m = +ym.slice(5), n = new Date(y, m, 0).getDate(), c = el(V, 'section', 'card cal');
    for (const x of '일월화수목금토') el(c, 'span', 'dow', x); for (let i = 0; i < new Date(y, m - 1, 1).getDay(); i++) el(c, 'span');
    if (!dayPick || !dayPick.startsWith(ym)) dayPick = today().startsWith(ym) ? today() : ym + '-01';
    for (let i = 1; i <= n; i++) {
      const d = `${ym}-${pad(i)}`, v = sum(all.filter(r => r.d === d)), f = F.some(x => Math.min(x.day, n) === i) || O.some(x => x.d === d && x.sub !== '고정비'), b = btn(c, 'day' + (d === dayPick ? ' on' : '') + (d === today() ? ' today' : ''), '', () => { dayPick = d; draw(); }, `${i}일 ${v ? won(v) : ''}${f ? ' 할 일 있음' : ''}`);
      el(b, 'span', '', i); el(b, 'small', '', v ? (Math.abs(v) >= 10000 ? (v / 10000).toFixed(v >= 100000 ? 0 : 1).replace('.0', '') + '만' : v.toLocaleString('ko-KR')) : ''); if (f) el(b, 'i', 'pin');
    }
    const l = el(V, 'section', 'card'), L = all.filter(r => r.d === dayPick), P = F.filter(x => Math.min(x.day, n) === +dayPick.slice(8)), h = el(l, 'div', 'lhead'); el(h, 'h3', '', dayName(dayPick)); el(h, 'b', 'num', won(sum(L)));
    for (const f of P) { const b = btn(l, 'row', '', () => editFix(f)); el(b, 'i', '', '📌', { 'aria-hidden': 'true' }); const t = el(b, 'span', 'what'); el(t, 'span', 'shop', f.n); el(t, 'span', 'sub', '고정비'); el(b, 'span', 'num', won(f.w)); }
    const Q = outs().filter(x => x.d === dayPick && x.sub !== '고정비'); for (const x of Q) outRow(l, x);
    for (const r of L) rowBtn(l, r); if (!L.length && !P.length && !Q.length) el(l, 'p', 'empty', '적힌 것이 없습니다.');
  },
  fix() {
    monthHead(); const F = fixOf(ym), c = el(V, 'section', 'card total'); el(c, 'span', 'muted small', '매달 나가는 돈'); el(c, 'strong', '', won(sum(F)));
    const chk = F.filter(f => f.chk).length, sm = sum(F.filter(f => f.sms)); if (sm) el(c, 'span', 'small muted', `이 중 ${won(sm)}은 결제 문자로 내역에도 들어 있습니다.`); if (chk) el(c, 'span', 'small', `확인이 필요한 것 ${chk}개. 눌러서 금액을 확인해 주세요.`);
    const l = el(V, 'section', 'card'); btn(l, 'wide', '+ 고정비 추가', () => editFix(null)); if (!F.length) el(l, 'p', 'empty', '이 달의 고정비가 없습니다.');
    for (const f of F) { const b = btn(l, 'row', '', () => editFix(f)); el(b, 'span', 'dday', `${f.day}일`); const t = el(b, 'span', 'what'), s = el(t, 'span', 'shop', f.n); if (f.chk) el(s, 'em', 'tag', '확인 필요'); el(t, 'span', 'sub', [f.c, f.to && `${f.to}까지`, f.m].filter(Boolean).join(' · ')); el(b, 'span', 'num', won(f.w)); }
  },
  stat() {
    monthHead(true); const y = ym.slice(0, 4), all = S.rows.filter(r => r.d.startsWith(y)), c = el(V, 'section', 'card total'); el(c, 'span', 'muted small', `${y}년에 쓴 돈`); el(c, 'strong', '', won(sum(all))); el(c, 'span', 'small muted', '고정비 탭에 적은 돈은 넣지 않은 금액입니다.');
    if (!all.length) return el(V, 'p', 'empty', '이 해에는 적힌 것이 없습니다.');
    const m = el(V, 'section', 'card'); el(m, 'h3', '', '달마다'); const M = Array.from({ length: 12 }, (_, i) => sum(all.filter(r => +r.d.slice(5, 7) === i + 1))), mx = Math.max(...M);
    M.forEach((v, i) => { if (v) bar(m, `${i + 1}월`, v, mx, () => { ym = `${y}-${pad(i + 1)}`; go('list'); }); });
    const k = el(V, 'section', 'card'); el(k, 'h3', '', '항목마다'); catBars(k, all, n => { pick = pick === n ? null : n; draw(); });
    if (pick) { const p = el(V, 'section', 'card'), P = all.filter(r => r.c === pick), T = {}; el(p, 'h3', '', `${pick}: 많이 쓴 곳`); for (const r of P) { const n = r.s || '(이름 없음)'; T[n] = (T[n] || 0) + r.w; } const L = Object.entries(T).sort((a, b) => b[1] - a[1]).slice(0, 10); for (const [n, v] of L) { const q = el(p, 'div', 'row flat'); el(q, 'span', 'what', n); el(q, 'span', 'num', won(v)); } }
  },
  set() {
    const a = el(V, 'section', 'card'); el(a, 'h3', '', '한 달 예산'); el(a, 'p', 'muted small', '고정비까지 더한 금액으로 봅니다. 정하지 않으려면 비워 두세요.');
    const l = el(a, 'label', 'field'); el(l, 'span', '', '금액'); const i = el(l, 'input', 'money', null, { type: 'text', inputmode: 'numeric', placeholder: '예: 3,000,000' }); i.value = cnum(S.budget); i.oninput = () => { const n = i.value.replace(/\D/g, '').slice(0, 9); i.value = n ? (+n).toLocaleString('ko-KR') : ''; };
    btn(a, 'primary', '예산 저장', () => { put({ type: 'budget', k: 'budget', v: { w: +i.value.replace(/,/g, '') || 0 } }); toast('저장했습니다.'); });
    const b = el(V, 'section', 'card'); el(b, 'h3', '', '자료');
    for (const t of [base?.upto ? `결제 문자는 ${base.upto}까지 들어 있습니다.` : '아직 받은 자료가 없습니다.', base?.made ? `노트북이 정리한 때: ${base.made}` : '', S.wait ? `폰에서 적은 ${S.wait}개를 노트북이 가져가기를 기다리고 있습니다. 합계에는 이미 들어 있습니다.` : '', '문자가 오지 않은 결제, 현금, 계좌이체는 직접 적어야 합니다.', '새 결제 문자는 폰의 문자 백업이 끝난 뒤에 들어옵니다.']) if (t) el(b, 'p', 'small', t);
    btn(b, '', '지금 새로 받기', connect);
    const g = el(V, 'section', 'card'); el(g, 'h3', '', '구글 시트 "가계부 DB"'); el(g, 'p', 'muted small', '같은 자료가 들어 있는 시트입니다. 시트에서 고치면 앱을 열거나 맞출 때 들어옵니다.');
    for (const t of [sheetInfo.problem, sheetInfo.errors ? `잘못 적혀서 넣지 못한 줄이 ${sheetInfo.errors}개 있습니다. 시트의 error 칸을 봐 주세요.` : '', conf.sheetAt ? `마지막으로 맞춘 때: ${Sheet.stamp(conf.sheetAt).slice(0, 16)}` : '아직 만들지 않았습니다. 구글 드라이브를 연결하면 저절로 만들어집니다.']) if (t) el(g, 'p', 'small', t);
    if (conf.dbId) el(g, 'a', '', '시트 열기', { href: Sheet.link(conf.dbId), target: '_blank', rel: 'noopener' });
  }
};
function draw() {
  const y = scrollY; V.replaceChildren(); $('#title').textContent = TITLE[view];
  for (const b of document.querySelectorAll('.nav button')) { const on = b.dataset.v === view; b.classList.toggle('active', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }
  $('#add').setAttribute('aria-label', view === 'car' ? '자동차 기록 적기' : '쓴 돈 적기'); $('#add').hidden = view === 'set' || view === 'fix' || view === 'plan' || view === 'stat'; Views[view](); scrollTo(0, y);
}
for (const b of document.querySelectorAll('.nav button')) b.onclick = () => go(b.dataset.v);
$('#add').onclick = () => view === 'car' ? editCar(null) : edit(null, view === 'cal' ? dayPick : ym === today().slice(0, 7) ? today() : ym + '-01');
$('#gear').onclick = () => go('set'); $('#connect').onclick = connect; $('#sync').onclick = connect;
document.addEventListener('visibilitychange', () => { if (!document.hidden) { status(); sync(); } });
addEventListener('online', () => sync()); setInterval(() => { if (!document.hidden) sync(); }, 5 * 60000);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
build(); draw(); status(); sync();
