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
const uid = () => Date.now() + '-' + Math.random().toString(36).slice(2, 8).padEnd(6, '0');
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
let base = LS.get('data', null), events = LS.get('events', []), conf = LS.get('conf', {}), sent = LS.get('sent', '');
if (!conf.device) { conf.device = Math.random().toString(36).slice(2, 8); LS.set('conf', conf); }
let S = { rows: [], fix: [], cats: [], budget: 0, wait: 0 };
function build() {
  const b = base || { rows: [], fix: {}, cats: [], budget: 0, done: [] }, done = new Set(b.done || []);
  const rows = new Map((b.rows || []).map(([k, d, h, s, c, w, p, f, m]) => [k, { k, d, h, s, c, w, p, b: f, m }])), all = new Map([...rows].map(([k, r]) => [k, { ...r }]));
  const fix = new Map(Object.entries(b.fix || {}).map(([k, v]) => [k, { ...v, k }])); let budget = b.budget || 0, wait = 0;
  for (const e of events) {
    if (done.has(e.id)) continue; wait++;
    if (e.type === 'add') { const r = { h: '', s: '', c: '기타', p: '', m: '', ...e.v, k: e.k, b: '폰에서 적음', wait: true }; rows.set(e.k, r); all.set(e.k, { ...r }); }
    else if (e.type === 'edit' && rows.has(e.k)) { Object.assign(rows.get(e.k), e.v, { wait: true }); Object.assign(all.get(e.k), e.v); }
    else if (e.type === 'del') rows.delete(e.k);
    else if (e.type === 'undel' && all.has(e.k)) rows.set(e.k, { ...all.get(e.k) });
    else if (e.type === 'fix') fix.set(e.k, { ...e.v, k: e.k });
    else if (e.type === 'fixdel') fix.delete(e.k);
    else if (e.type === 'budget') budget = e.v.w;
  }
  const L = [...rows.values()].sort((a, c) => (c.d + c.h).localeCompare(a.d + a.h));
  const F = [...fix.values()].sort((a, c) => a.day - c.day || a.n.localeCompare(c.n));
  const base0 = b.cats?.length ? b.cats : ['식사', '마트·편의점', '카페·간식', '기타'];
  S = { rows: L, fix: F, budget, wait, cats: [...new Set([...base0, ...L.map(r => r.c), ...F.map(f => f.c)])] };
}
function put(...list) {
  for (const e of list) events.push({ id: uid(), v: {}, ...e });
  LS.set('events', events); build(); draw(); sync();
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
    const r = await fetch('https://www.googleapis.com/' + url, { ...o, headers: { Authorization: 'Bearer ' + t, ...o.headers } });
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
    if (type === 'select') { F[k] = el(l, 'select'); for (const x of o.list) el(F[k], 'option', '', x || '모름', { value: x }); F[k].value = val; }
    else {
      F[k] = el(l, 'input', type === 'money' ? 'money' : '', null, { type: type === 'money' ? 'text' : type, autocomplete: 'off', ...(o.ph ? { placeholder: o.ph } : {}), ...(o.attr || {}) }); F[k].value = val;
      if (type === 'money') { F[k].inputMode = 'numeric'; F[k].oninput = () => { const neg = F[k].value.trim().startsWith('-') ? '-' : '', n = F[k].value.replace(/\D/g, '').slice(0, 9); F[k].value = n ? neg + (+n).toLocaleString('ko-KR') : neg; }; }
    }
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
    dlg.close(); put({ type: 'del', k: r.k }); toast('지웠습니다. 합계에서도 빠졌습니다.', '되돌리기', () => put({ type: 'undel', k: r.k }));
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

/* ---------- 화면 ---------- */
let view = 'list', ym = today().slice(0, 7), pick = null, find = '', dayPick = null;
const V = $('#view'), TITLE = { list: '내역', cal: '달력', fix: '고정비', stat: '통계', set: '설정' };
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
const Views = {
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
    monthHead(); const all = S.rows.filter(r => r.d.startsWith(ym)), F = fixOf(ym), y = +ym.slice(0, 4), m = +ym.slice(5), n = new Date(y, m, 0).getDate(), c = el(V, 'section', 'card cal');
    for (const x of '일월화수목금토') el(c, 'span', 'dow', x); for (let i = 0; i < new Date(y, m - 1, 1).getDay(); i++) el(c, 'span');
    if (!dayPick || !dayPick.startsWith(ym)) dayPick = today().startsWith(ym) ? today() : ym + '-01';
    for (let i = 1; i <= n; i++) {
      const d = `${ym}-${pad(i)}`, v = sum(all.filter(r => r.d === d)), f = F.some(x => Math.min(x.day, n) === i), b = btn(c, 'day' + (d === dayPick ? ' on' : '') + (d === today() ? ' today' : ''), '', () => { dayPick = d; draw(); }, `${i}일 ${v ? won(v) : ''}${f ? ' 고정비 있음' : ''}`);
      el(b, 'span', '', i); el(b, 'small', '', v ? (Math.abs(v) >= 10000 ? (v / 10000).toFixed(v >= 100000 ? 0 : 1).replace('.0', '') + '만' : v.toLocaleString('ko-KR')) : ''); if (f) el(b, 'i', 'pin');
    }
    const l = el(V, 'section', 'card'), L = all.filter(r => r.d === dayPick), P = F.filter(x => Math.min(x.day, n) === +dayPick.slice(8)), h = el(l, 'div', 'lhead'); el(h, 'h3', '', dayName(dayPick)); el(h, 'b', 'num', won(sum(L)));
    for (const f of P) { const b = btn(l, 'row', '', () => editFix(f)); el(b, 'i', '', '📌', { 'aria-hidden': 'true' }); const t = el(b, 'span', 'what'); el(t, 'span', 'shop', f.n); el(t, 'span', 'sub', '고정비'); el(b, 'span', 'num', won(f.w)); }
    for (const r of L) rowBtn(l, r); if (!L.length && !P.length) el(l, 'p', 'empty', '적힌 것이 없습니다.');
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
  }
};
function draw() {
  const y = scrollY; V.replaceChildren(); $('#title').textContent = TITLE[view];
  for (const b of document.querySelectorAll('.nav button')) { const on = b.dataset.v === view; b.classList.toggle('active', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }
  $('#add').hidden = view === 'set' || view === 'fix' || view === 'stat'; Views[view](); scrollTo(0, y);
}
for (const b of document.querySelectorAll('.nav button')) b.onclick = () => go(b.dataset.v);
$('#add').onclick = () => edit(null, view === 'cal' ? dayPick : ym === today().slice(0, 7) ? today() : ym + '-01');
$('#connect').onclick = connect; $('#sync').onclick = connect;
document.addEventListener('visibilitychange', () => { if (!document.hidden) { status(); sync(); } });
addEventListener('online', () => sync()); setInterval(() => { if (!document.hidden) sync(); }, 5 * 60000);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
build(); draw(); status(); sync();
