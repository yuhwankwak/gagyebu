'use strict';
/* 보험 청구: 2세대 실손의 공제와 한도로 예상 보험금을 셈하고, 필요한 서류와 청구 기한을 알려 준다. 화면과 통신은 건드리지 않는다. */
const Claim = (() => {
  // [이름, 한 번에 빼는 공제, 한 번의 한도, 비급여를 빼는 곳인지]
  const KIND = {
    clinic: ['의원', 10000, 250000], dental: ['치과의원', 10000, 250000, true], oriental: ['한의원', 10000, 250000, true],
    hospital: ['병원·종합병원', 15000, 250000], dhosp: ['치과병원', 15000, 250000, true], ohosp: ['한방병원', 15000, 250000, true],
    tert: ['상급종합병원', 20000, 250000], pharm: ['약국 (처방전)', 8000, 50000]
  };
  const DOCS = { receipt: '진료비 영수증', detail: '진료비 세부내역서', drug: '약제비 영수증', rx: '처방전 (병명 코드)', cert: '진단서·소견서' };
  const DOSU = '2026-07-01', TIMES = 15, BIG = 100000;
  const names = { '': '실손 아님 (계산 안 함)', ...Object.fromEntries(Object.entries(KIND).map(([k, v]) => [k, v[0]])) };
  function guess(s) {   // 가게 이름으로 병원 종류를 짐작한다. 모르면 빈칸
    s = String(s || '').replace(/\s/g, '');
    if (/치과(대학)?병원/.test(s)) return 'dhosp'; if (/한방병원/.test(s)) return 'ohosp'; if (/치과|치$/.test(s)) return 'dental'; if (/한의원/.test(s)) return 'oriental';
    if (/의원|의학|이비인후|피부과|내과|외과|안과|산부인과|소아과|비뇨|재활$|과의?$/.test(s)) return 'clinic';
    if (/병원|의료원/.test(s)) return 'hospital'; if (/약국|약$/.test(s)) return 'pharm'; return '';
  }
  /* 비급여 칸: 빈칸은 모름, 숫자 하나는 전체 비급여, "내역번호=금액"은 방문마다 */
  function nonPay(s) {
    s = String(s ?? '').trim(); if (!s) return { all: null, each: {} }; if (/^\d+$/.test(s)) return { all: +s, each: {} };
    return { all: null, each: Object.fromEntries(s.split(',').map(x => { const [k, v] = x.split('='); return [k, +v]; })) };
  }
  const got = s => String(s || '').split(',').filter(x => DOCS[x]);
  const links = s => Object.fromEntries(String(s || '').split(/\s+/).filter(Boolean).map(x => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)]; }));
  const okLink = s => /^https:\/\/[^\s<>"'=]+\.[^\s<>"'|]{1,480}$/.test(s);
  function visits(p, R) {   // 같은 날 같은 병원에서 여러 번 결제한 것은 방문 한 번. 약국은 따로
    if (!R.length) return p.pd > 0 ? [{ d: p.d, paid: p.pd, kd: p.kd, ids: [] }] : [];
    const m = new Map();
    for (const r of R) { const kd = p.kd !== 'pharm' && guess(r.s) === 'pharm' ? 'pharm' : p.kd, k = r.d + kd; m.has(k) ? (m.get(k).paid += r.w, m.get(k).ids.push(r.k)) : m.set(k, { d: r.d, paid: r.w, kd, ids: [r.k] }); }
    return [...m.values()].sort((a, b) => a.d.localeCompare(b.d));
  }
  /* p: 청구 건, R: 묶은 병원비, before(날짜): 그해 그날보다 앞선 도수치료 횟수 */
  function calc(p, R, before) {
    if (!KIND[p.kd]) return null; const V = visits(p, R), N = nonPay(p.np), total = V.reduce((a, v) => a + v.paid, 0), care = V.filter(v => v.kd !== 'pharm'), sum = care.reduce((a, v) => a + v.paid, 0); let year = '', here = 0, upto = false;
    for (const v of V) {
      const [, ded, max, cut] = KIND[v.kd], drug = v.kd === 'pharm', late = p.ds && !drug && v.d >= DOSU, own = v.ids.filter(k => k in N.each);
      let np = drug ? 0 : own.length ? own.reduce((a, k) => a + N.each[k], 0) : N.all === null ? null : care.length === 1 ? N.all : Math.round(N.all * v.paid / sum);
      if (np !== null) np = Math.min(np, v.paid);
      const out = cut && !drug || late, cover = v.paid - (out ? np ?? 0 : 0);
      v.np = np; v.cut = out ? np ?? 0 : 0; v.ded = ded; v.max = max; v.pay = Math.min(max, Math.max(0, cover - ded)); v.why = v.paid <= ded ? '공제 미만' : cover <= ded ? '비급여 빼면 공제 미만' : ''; v.capped = cover - ded > max;
      if (late) { if (v.d.slice(0, 4) !== year) { year = v.d.slice(0, 4); here = 0; } v.nth = (before ? before(v.d) : 0) + ++here; if (v.nth > TIMES) { v.pay = 0; v.why ||= `도수치료 연 ${TIMES}회 넘음`; } }
      if (v.pay && out && (np === null || !own.length && care.length > 1)) upto = true;
    }
    const est = V.reduce((a, v) => a + v.pay, 0); return { V, total, est, upto, why: V.length && !est ? V[0].why : '' };
  }
  const late = p => p.t === 'in' && p.ds && p.st !== 'none' && KIND[p.kd];
  function before(p, plans, rowsOf) {   // 다른 청구 건에 적힌 도수치료를 센다
    const me = p.k || '~', L = !p.ds ? [] : plans.filter(x => x.k !== p.k && late(x)).flatMap(x => visits(x, rowsOf(x)).filter(v => v.kd !== 'pharm' && v.d >= DOSU).map(v => [v.d, x.k]));
    return d => L.filter(([e, k]) => e.slice(0, 4) === d.slice(0, 4) && (e < d || e === d && k < me)).length;
  }
  /* 필요한 서류. code는 처방전이나 진단서 가운데 하나 */
  function papers(p, c) {
    const V = c ? c.V : [], drug = p.kd === 'pharm' || V.some(v => v.kd === 'pharm'), care = p.kd !== 'pharm', need = [], has = got(p.dc);
    if (!KIND[p.kd]) return { need, miss: [], maybe: [], has };
    const np = V.some(v => v.np > 0), blank = care && V.some(v => v.kd !== 'pharm' && v.np === null);
    if (care) need.push('receipt'); if (care && (np || p.ds)) need.push('detail'); if (drug) need.push('drug'); if (p.ds || c && c.total > BIG) need.push('code');
    const ok = x => x === 'code' ? has.includes('rx') || has.includes('cert') : has.includes(x);
    return { need, has, miss: need.filter(x => !ok(x)), maybe: blank && !need.includes('detail') ? ['detail'] : [] };
  }
  const low = (kd, paid) => paid <= (KIND[kd]?.[1] ?? 8000);   // 종류를 모르면 가장 작은 공제로 본다
  return { KIND, DOCS, names, guess, nonPay, got, links, okLink, visits, calc, before, papers, low, TIMES, DOSU };
})();
if (typeof module !== 'undefined') module.exports = Claim;
