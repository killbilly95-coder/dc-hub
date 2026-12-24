{
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (v, d = 0) => v == null || isNaN(v) ? '' : Number(v).toLocaleString('ko-KR', {maximumFractionDigits: d, minimumFractionDigits: d});
const ST = {'착공 전': 'p', '공사 중': 's', '준공': 'd'};
const STAGES = ['착공 전', '공사 중', '준공'];
const CAP = new Set(['서울', '인천', '경기']);
const store = {
  get(k, d) { try { const v = localStorage.getItem('dchub.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dchub.' + k, JSON.stringify(v)); } catch {} }
};
const today = (() => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; })();

const tip = $('tip');
function showTip(e, html) { tip.innerHTML = html; tip.style.display = 'block'; const w = tip.offsetWidth, h = tip.offsetHeight; let x = e.clientX + 14, y = e.clientY + 14; if (x + w > innerWidth - 8) x = e.clientX - w - 14; if (y + h > innerHeight - 8) y = e.clientY - h - 14; tip.style.left = Math.max(8, x) + 'px'; tip.style.top = Math.max(8, y) + 'px'; }
function hideTip() { tip.style.display = 'none'; }
function toast(t) { const el = $('toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => el.style.display = 'none', 2200); }

let S = [], M = null, G = null, R = null;
const st = Object.assign({stages: [...STAGES], sido: '전체', fav: false, q: '', sort: 'permit', dir: -1}, store.get('filters', {}));
st.q = st.q || '';
let stars = new Set(store.get('stars', []));
const FIRST = innerWidth < 601 ? 10 : 20;
let openId = null, shown = FIRST;
let zoom = 'all', layerDc = true, layerSub = true, layerZone = true;
let trendMode = 'area', trendRg = '전국';

const capOf = s => s.capMw ?? s.capIt ?? null;
function capLabel(s) {
  const a = [];
  if (s.capMw != null) a.push(`${fmt(s.capMw, s.capMw % 1 ? 1 : 0)}${s.capBasis === '수전' ? ' 수전' : ''}`);
  if (s.capIt != null) a.push(`IT ${fmt(s.capIt, s.capIt % 1 ? 1 : 0)}`);
  return a.join(' · ');
}

/* ---------- 데이터 읽기 ---------- */
async function load() {
  const get = async p => { const r = await fetch(p); if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); };
  [S, M, G, R] = await Promise.all([get('data/sites.json'), get('data/meta.json'), get('data/map.json'), get('data/grid.json')]);
  const pu = String(M.permits.updated || ''); $('upd').textContent = `인허가 기준 ${pu.length === 8 ? `${pu.slice(0, 4)}-${pu.slice(4, 6)}-${pu.slice(6)}` : M.built}`;
  renderHero(); renderMapBase(); renderTrend(); renderDur(); renderBySido(); buildFilters(); renderList(); renderPipe(); renderStall(); renderGrid(); renderPower(); renderPolicy();
  get('data/reports.json').then(renderReports).catch(() => {});   // 없어도 나머지 화면은 그대로
}

/* ---------- 요약 ---------- */
function renderHero() {
  const back = n => { const d = new Date(today + 'T00:00:00'); d.setFullYear(d.getFullYear() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const t1 = back(1), t2 = back(2), sum = xs => xs.reduce((t, s) => t + (s.area || 0), 0) / 1e4;
  const win = k => { const x = S.filter(s => s[k] > t1 && s[k] <= today), y = S.filter(s => s[k] > t2 && s[k] <= t1); return {n: x.length, a: sum(x), pn: y.length, pa: sum(y)}; };
  const P = win('permit'), T = win('start'), D = win('done'), on = S.filter(s => s.stage === '공사 중'), pre = S.filter(s => s.stage === '착공 전');
  const chg = o => { if (!o.pa) return ''; const c = (o.a / o.pa - 1) * 100; return `<span class="pill ${c >= 0 ? 'up' : 'dn'}">연면적 ${c >= 0 ? '▲' : '▼'} ${fmt(Math.abs(c), 1)}%</span>`; };
  const I = M.ict, li = I.months.length - 1, cs = [...CAP], ot = Object.keys(I.sido).filter(k => !CAP.has(k));
  const avg = (ks, e) => { let t = 0; for (let i = e - 11; i <= e; i++) ks.forEach(k => t += I.sido[k][i] || 0); return t / 12; };
  const grow = (ks, e) => avg(ks, e) - avg(ks, e - 12), sg = v => (v >= 0 ? '+' : '−') + fmt(Math.abs(v));
  const yrs = []; for (let e = li; e >= 23; e -= 12) yrs.unshift([I.months[e], grow(cs, e)]);
  const mx = Math.max(...yrs.map(y => y[1]));
  const card = (t, w, v, l, f) => `<div class="kpi"><div class="t">${t}<span class="pill">${w}</span></div><div class="v">${v}</div>${l.map(x => `<div class="l">${x}</div>`).join('')}<div class="f">${f}</div></div>`;
  const num = (n, u) => `<span>${n}<small>${u}</small></span>`;
  $('kpis').innerHTML =
    card('건축허가', '최근 12개월', num(P.n, '건') + chg(P), [`연면적 <b>${fmt(P.a, 1)}만㎡</b>`, `직전 12개월 <b>${P.pn}건 · ${fmt(P.pa, 1)}만㎡</b>`], '허가일 기준') +
    card('착공', '최근 12개월', num(T.n, '건') + chg(T), [`연면적 <b>${fmt(T.a, 1)}만㎡</b>`, `최근 12개월 준공 <b>${D.n}건 · ${fmt(D.a, 1)}만㎡</b>`], '실제착공일 기준') +
    card('공사 중', '현재', num(on.length, '곳'), [`연면적 <b>${fmt(sum(on), 1)}만㎡</b>`, `수도권 <b>${on.filter(s => s.region === '수도권').length}곳</b> · 비수도권 <b>${on.filter(s => s.region !== '수도권').length}곳</b>`, `허가만 받고 착공 전 <b>${pre.length}곳</b>`], '착공일이 있고 사용승인일이 없는 곳') +
    card('전기 사용량 증가', '최근 1년 · 수도권', num(sg(grow(cs, li)), 'MW'), [`1년 전 같은 기간 <b>${sg(grow(cs, li - 12))}MW</b> · 비수도권 <b>${sg(grow(ot, li))}MW</b>`, `<div class="spark" role="img" aria-label="해마다 증가분">${yrs.map(([m, v]) => `<i style="height:${Math.max(0, v) / mx * 100}%" title="${esc(m)}까지 1년 ${sg(v)}MW"></i>`).join('')}</div>`], `정보통신업 12개월 평균의 증가분(${esc(I.latest || I.months[li])}까지) · 신규 가동 추정에 참고`);
  $('sumN').textContent = `전체 인허가 ${S.length}건 · 용량이 확인된 곳 ${S.filter(s => capOf(s) != null).length}건`;
}

/* ---------- 지도 ---------- */
const proj = (lon, lat) => [(lon - G.lon0) * G.k * G.c, (G.lat1 - lat) * G.k];
const VB = {all: () => [92, 0, 352, G.h], cap: () => { const [x0, y0] = proj(126.35, 38.05), [x1, y1] = proj(127.75, 36.85); return [x0, y0, x1 - x0, y1 - y0]; }};
const GEO = {lot: '번지 위치에 표시', near: '가까운 번지 위치에 표시', ri: '리 중심에 표시', sgg: '시군구 중심에 표시'};
let V = null, base = null, tileT = 0, raf = 0, dragged = false; // V = 지금 보이는 범위, base = 전국 · 수도권 버튼의 범위
const pts = new Map();
const LAB = {서울: [126.98, 37.56], 인천: [126.5, 37.5], 경기: [127.45, 37.3], 강원: [128.3, 37.75], 충북: [127.75, 36.85], 충남: [126.85, 36.5], 대전: [127.4, 36.33], 전북: [127.15, 35.75], 전남광주: [126.95, 34.95], 경북: [128.75, 36.4], 대구: [128.57, 35.85], 경남: [128.25, 35.4], 울산: [129.25, 35.55], 부산: [129.05, 35.18], 제주: [126.55, 33.38]};
function resetView() { base = VB[zoom](); V = [...base]; paint(); }
function renderMapBase() {
  $('map').innerHTML = '<defs><radialGradient id="gz"><stop offset="0" stop-color="#ec5f6d" stop-opacity=".6"/><stop offset="1" stop-color="#ec5f6d" stop-opacity="0"/></radialGradient><radialGradient id="gk"><stop offset="0" stop-color="#3fae72" stop-opacity=".55"/><stop offset="1" stop-color="#3fae72" stop-opacity="0"/></radialGradient></defs>' +
    `<g>${G.sido.map(s => `<path class="sido" d="${s.d}" vector-effect="non-scaling-stroke"/>`).join('')}</g><g id="gTile"></g><g id="gTop"></g>`;
  resetView();
}
const zoomed = () => base && V[2] < base[2] * .999;
function paint() { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { drawMap(); clearTimeout(tileT); tileT = setTimeout(drawTiles, 150); }); }
// 배율 f(1보다 작으면 확대), 화면에서 (fx, fy) 비율 지점을 고정하고, (dx, dy)만큼 옮긴다
function moveView(f, fx = .5, fy = .5, dx = 0, dy = 0) {
  const w = Math.min(base[2], Math.max(base[2] * f * (V[2] / base[2]), .9)), h = w * base[3] / base[2];
  const x = V[0] + V[2] * fx - w * fx - dx * w, y = V[1] + V[3] * fy - h * fy - dy * h;
  V = [Math.min(base[0] + base[2] - w, Math.max(base[0], x)), Math.min(base[1] + base[3] - h, Math.max(base[1], y)), w, h];
  hideTip(); paint();
}
// 가까이 보면 길과 건물이 있는 배경 지도를 깐다. 못 받아 오면 시도 경계만 보인다.
function drawTiles() {
  const g = $('gTile'), deg = V[2] / (G.k * G.c), px = $('map').clientWidth || 600;
  const on = deg < .7; $('map').classList.toggle('near', on); $('osm').hidden = !on;
  if (!on) { g.innerHTML = ''; return; }
  const z = Math.max(8, Math.min(18, Math.round(Math.log2(360 * px / (256 * deg))))), n = 2 ** z;
  const tx = lon => (lon + 180) / 360 * n, ty = lat => { const r = lat * Math.PI / 180; return (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * n; };
  const lonOf = x => x / n * 360 - 180, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
  const lon = x => x / (G.k * G.c) + G.lon0, lat = y => G.lat1 - y / G.k, keep = new Set();
  for (let x = Math.floor(tx(lon(V[0]))); x <= Math.floor(tx(lon(V[0] + V[2]))); x++)
    for (let y = Math.floor(ty(lat(V[1]))); y <= Math.floor(ty(lat(V[1] + V[3]))); y++) {
      const id = `t${z}-${x}-${y}`; keep.add(id);
      if (document.getElementById(id)) continue;
      const [x0, y0] = proj(lonOf(x), latOf(y)), [x1, y1] = proj(lonOf(x + 1), latOf(y + 1)), im = document.createElementNS('http://www.w3.org/2000/svg', 'image');
      im.id = id; im.setAttribute('x', x0); im.setAttribute('y', y0); im.setAttribute('width', (x1 - x0) * 1.004); im.setAttribute('height', (y1 - y0) * 1.004);
      im.setAttribute('preserveAspectRatio', 'none'); im.onerror = () => im.remove();
      im.setAttribute('href', `https://tile.openstreetmap.org/${z}/${x}/${y}.png`); g.append(im);
    }
  [...g.children].forEach(im => { if (!keep.has(im.id)) im.remove(); });
}
function drawMap() {
  const svg = $('map'); if (!V || !$('gTop')) return;
  const sc = V[2] / 352, near = sc < .15;
  svg.setAttribute('viewBox', V.join(' '));
  let h = '';
  if (layerSub) h += M.power.subs.map(s => { const [x, y] = proj(s.lon, s.lat), r = (s.mw ? 13 + Math.sqrt(s.mw) * .55 : 14) * Math.min(1, sc * 2); return `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${s.mw ? 'gk' : 'gz'})" data-s="${esc(s.name)}"/>`; }).join('');
  const names = zoom === 'cap' ? ['서울', '인천', '경기'] : Object.keys(LAB).filter(k => !['서울', '인천', '대전'].includes(k));
  if (!near) h += names.map(n => { const [x, y] = proj(...LAB[n]); return `<text x="${x}" y="${y}" text-anchor="middle" style="font-size:${12 * sc}px;stroke-width:${3 * sc}px">${n}</text>`; }).join('');
  if (layerZone) h += M.zones.map(z => { const [x, y] = proj(z.lon, z.lat), r = 5.5 * sc; return `<path class="zone" d="M${x},${y - r}l${r},${r}l${-r},${r}l${-r},${-r}Z" stroke-width="${sc}" data-z="${esc(z.name)}"/>`; }).join('');
  if (layerDc) {
    const list = filtered().filter(s => s.lon != null).sort((a, b) => (capOf(b) || 0) - (capOf(a) || 0)), same = {};
    list.forEach(s => (same[s.lon + ',' + s.lat] ||= []).push(s));
    h += list.map(s => {
      let [x, y] = proj(s.lon, s.lat); const c = capOf(s), r = (c ? 4 + Math.sqrt(c) * .32 : 4) * sc, on = s.id === openId, g = same[s.lon + ',' + s.lat];
      if (near && g.length > 1) { const t = 2 * Math.PI * g.indexOf(s) / g.length, d = Math.max(9, g.length * 3) * sc; x += d * Math.cos(t); y += d * Math.sin(t); } // 같은 자리에 겹친 점은 둥글게 펼친다
      return `<circle class="dc ${ST[s.stage]}${on ? ' on' : ''}" cx="${x.toFixed(4)}" cy="${y.toFixed(4)}" r="${r.toFixed(4)}" stroke-width="${((on ? 3 : 1.2) * sc).toFixed(4)}" data-id="${esc(s.id)}"/>`;
    }).join('');
  }
  if (zoom === 'all' && !zoomed()) { // 울릉도 · 독도는 본토에서 멀어 따로 보여 준다
    const gb = G.sido.find(s => s.n === '경북'), [ux, uy] = proj(130.87, 37.5), [dx, dy] = proj(131.867, 37.242), X = 346, Y = 14, W = 92, H = 50;
    h += `<rect class="ins" x="${X}" y="${Y}" width="${W}" height="${H}" rx="6"/><svg x="${X}" y="${Y}" width="${W}" height="${H}" viewBox="${ux - 22} ${uy - 18} 124 67">${gb ? `<path class="sido" d="${gb.d}" vector-effect="non-scaling-stroke"/>` : ''}<circle cx="${dx}" cy="${dy}" r="2.5" fill="#aab2c0"/></svg><text x="${X + 18}" y="${Y + 40}" text-anchor="middle" style="font-size:10px;stroke-width:2px">울릉도</text><text x="${X + 74}" y="${Y + 46}" text-anchor="middle" style="font-size:10px;stroke-width:2px">독도</text>`;
  }
  $('gTop').innerHTML = h;
  $('mOut').disabled = $('mFit').disabled = !zoomed();
}
const byId = id => S.find(s => s.id === id);
$('map').addEventListener('pointermove', e => {
  if (pts.size) return hideTip();
  const t = e.target, id = t.dataset.id, sn = t.dataset.s, zn = t.dataset.z;
  if (id) { const s = byId(id); showTip(e, `<b>${esc(s.name)}</b><br>${esc(s.addr)}<br>${esc(s.stage)} · 허가 ${esc(s.permit)}${capOf(s) != null ? `<br>용량 ${esc(capLabel(s))} MW` : ''}<br><span class="mut">${GEO[s.geo] || '동 중심에 표시'}</span>`); }
  else if (sn) { const s = M.power.subs.find(x => x.name === sn); showTip(e, `<b>${esc(s.name)} 345kV</b><br>남은 여유 ${s.mw ? fmt(s.mw) + ' MW' : '없음'}<br>${esc(s.serves.slice(0, 6).join(', '))}${s.serves.length > 6 ? ' 외' : ''}`); }
  else if (zn) { const z = M.zones.find(x => x.name === zn); showTip(e, `<b>${esc(z.name)}</b><br>${esc(z.type)} · ${esc(z.date)}<br>${esc(z.desc)}`); }
  else hideTip();
});
$('map').addEventListener('pointerleave', hideTip);
$('map').addEventListener('click', e => { if (dragged) return; const id = e.target.dataset.id; if (!id) return; openRow(id, true); });
const at = (x, y) => { const b = $('map').getBoundingClientRect(); return [(x - b.left) / b.width, (y - b.top) / b.height, b]; };
$('map').addEventListener('wheel', e => { // 트랙패드로 오므리고 벌리는 동작도 ctrlKey로 들어온다
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault(); const [fx, fy] = at(e.clientX, e.clientY), d = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
  moveView(Math.exp(Math.max(-60, Math.min(60, d)) * .006), fx, fy);
}, {passive: false});
// 마우스는 끌어서 옮기고, 손가락은 두 개로 확대하고 옮긴다(한 손가락은 화면 넘기기)
$('map').addEventListener('pointerdown', e => { if (e.button) return; if (!pts.size) dragged = false; pts.set(e.pointerId, [e.clientX, e.clientY, e.clientX, e.clientY]); });
addEventListener('pointermove', e => {
  const p = pts.get(e.pointerId); if (!p) return;
  const old = [...pts.values()].map(q => [q[0], q[1]]); p[0] = e.clientX; p[1] = e.clientY;
  if (Math.hypot(p[0] - p[2], p[1] - p[3]) > 4) dragged = true;
  const now = [...pts.values()], mid = l => [l.reduce((a, q) => a + q[0], 0) / l.length, l.reduce((a, q) => a + q[1], 0) / l.length];
  if (now.length === 1 && e.pointerType !== 'mouse' || !dragged) return;
  const gap = l => l.length < 2 ? 1 : Math.max(20, Math.hypot(l[0][0] - l[1][0], l[0][1] - l[1][1]));
  const [ox, oy] = mid(old), [nx, ny] = mid(now), [fx, fy, b] = at(ox, oy);
  moveView(gap(old) / gap(now), fx, fy, (nx - ox) / b.width, (ny - oy) / b.height);
});
['pointerup', 'pointercancel'].forEach(t => addEventListener(t, e => pts.delete(e.pointerId)));
$('mIn').onclick = () => moveView(.5);
$('mOut').onclick = () => moveView(2);
$('mFit').onclick = resetView;
const press = (on, off) => { on.setAttribute('aria-pressed', 'true'); off.forEach(b => b.setAttribute('aria-pressed', 'false')); };
$('zAll').onclick = () => { zoom = 'all'; press($('zAll'), [$('zCap')]); resetView(); };
$('zCap').onclick = () => { zoom = 'cap'; press($('zCap'), [$('zAll')]); resetView(); };
$('lDc').onchange = e => { layerDc = e.target.checked; drawMap(); };
$('lSub').onchange = e => { layerSub = e.target.checked; drawMap(); };
$('lZone').onchange = e => { layerZone = e.target.checked; drawMap(); };

/* ---------- 추이 ---------- */
function trendData() {
  const rows = S.filter(s => trendRg === '전국' || s.region === trendRg);
  const y1 = +today.slice(0, 4), years = []; for (let y = 2020; y <= y1; y++) years.push(String(y));
  const v = s => trendMode === 'cnt' ? 1 : (s.area || 0) / 10000;
  return years.map(y => {
    const o = {y, p: 0, s: 0, d: 0};
    rows.forEach(s => { if (s.permit?.startsWith(y)) o.p += v(s); if (s.start?.startsWith(y)) o.s += v(s); if (s.done?.startsWith(y)) o.d += v(s); });
    return o;
  });
}
function step(m) { const r = (m || 1) / 5, p = 10 ** Math.floor(Math.log10(r)), n = r / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
function nice(m) { const k = step(m); return Math.ceil((m || 1) / k) * k; }
const ticks = m => { const k = step(m), a = []; for (let v = 0; v <= nice(m) + 1e-9; v += k) a.push(v); return a; };
function renderTrend() {
  const svg = $('trendC'), W = svg.clientWidth || 600, H = innerWidth < 601 ? 300 : innerWidth > 1000 ? 340 : 430, L = 40, B = 26, T = 22;
  svg.setAttribute('height', H);
  const D = trendData(), max = nice(Math.max(...D.flatMap(d => [d.p, d.s, d.d])));
  const gw = (W - L) / D.length, bw = Math.max(4, Math.min(22, (gw - 14) / 3));
  const Y = v => T + (H - T - B) * (1 - v / max);
  const unit = trendMode === 'cnt' ? '건' : '만㎡';
  let h = '';
  for (const v of ticks(max)) { const y = Y(v); h += `<line class="ax" x1="${L}" x2="${W}" y1="${y}" y2="${y}"/><text x="${L - 6}" y="${y + 4}" text-anchor="end">${fmt(v, trendMode === 'cnt' || v === 0 || v >= 10 ? 0 : 1)}</text>`; }
  D.forEach((d, i) => {
    const x0 = L + gw * i + (gw - bw * 3 - 4) / 2;
    [['p', 'b1'], ['s', 'b2'], ['d', 'b3']].forEach(([k, c], j) => {
      const v = d[k], y = Y(v), hh = Math.max(0, H - B - y);
      if (hh > 0) h += `<path class="${c}" d="M${x0 + j * (bw + 2)},${H - B}V${y + Math.min(4, hh)}q0,-4 4,-4h${bw - 8}q4,0 4,4V${H - B}Z"/>`;
    });
    h += `<text x="${L + gw * i + gw / 2}" y="${H - 6}" text-anchor="middle">${d.y}${d.y === today.slice(0, 4) ? '*' : ''}</text>`;
    h += `<rect class="hit" x="${L + gw * i}" y="${T}" width="${gw}" height="${H - T - B}" data-i="${i}"/>`;
  });
  h += `<text x="${L - 6}" y="${T - 10}" text-anchor="end" style="font-size:12px">${unit}</text>`;
  svg.innerHTML = h;
  svg.onpointermove = e => { const i = e.target.dataset.i; if (i == null) return hideTip(); const d = D[i], dg = trendMode === 'cnt' ? 0 : 1; showTip(e, `<b>${d.y}년${d.y === today.slice(0, 4) ? ' (오늘까지)' : ''}</b><br>허가 ${fmt(d.p, dg)}${unit}<br>착공 ${fmt(d.s, dg)}${unit}<br>준공 ${fmt(d.d, dg)}${unit}`); };
  svg.onpointerleave = hideTip;
}
$('mCnt').onclick = () => { trendMode = 'cnt'; press($('mCnt'), [$('mArea')]); renderTrend(); };
$('mArea').onclick = () => { trendMode = 'area'; press($('mArea'), [$('mCnt')]); renderTrend(); };
$('trg').onchange = () => { trendRg = $('trg').value; renderTrend(); renderDur(); };
// 공급기간: 준공된 신축만. 대수선 · 증축은 기간이 짧아 섞으면 새로 짓는 기간이 짧아 보인다
function renderDur() {
  const rows = S.filter(s => s.kind === '신축' && s.permit && s.start && s.done && (trendRg === '전국' || s.region === trendRg));
  const avg = a => a.reduce((t, v) => t + v, 0) / a.length;
  const td = a => `<td class="n">${a.length ? fmt(avg(a), 1) : '–'}</td><td class="n">${a.length ? fmt(med(a), 1) : '–'}</td>`;
  $('durB').innerHTML = [['허가 → 착공', 'permit', 'start'], ['착공 → 준공', 'start', 'done'], ['허가 → 준공', 'permit', 'done']].map(([k, a, b]) => `<tr><th scope="row">${k}</th>${td(rows.map(s => mon(s[a], s[b])))}</tr>`).join('');
  $('durN').textContent = `${trendRg} 신축 준공 ${rows.length}건`;
}
const roT = new ResizeObserver(() => { if (S.length) { renderTrend(); renderIct(); } }); roT.observe($('trendC'));

function renderBySido() {
  const c = {}; S.forEach(s => { c[s.sido] = c[s.sido] || {n: 0, s: 0}; c[s.sido].n++; if (s.stage === '공사 중') c[s.sido].s++; });
  const top = Object.entries(c).sort((a, b) => b[1].n - a[1].n).slice(0, 6);
  const cap = S.filter(s => s.region === '수도권').length;
  $('bySido').innerHTML = `<div class="mut"><span>시 · 도별 인허가</span><span>건</span></div>` + top.map(([k, v]) => `<div><span>${esc(k)}</span><b>${v.n}</b></div>`).join('') + `<p class="small mut">수도권 ${cap}건(${Math.round(cap / S.length * 100)}%)</p>`;
}

/* ---------- 목록 ---------- */
function filtered() {
  const q = st.q.trim().toLowerCase();
  return S.filter(s => st.stages.includes(s.stage) && (st.sido === '전체' || s.sido === st.sido) && (!st.fav || stars.has(s.id)) &&
    (!q || [s.name, s.addr, s.capText, s.kind].join(' ').toLowerCase().includes(q)));
}
function sorted(rows) {
  const k = st.sort, d = st.dir, val = s => k === 'cap' ? capOf(s) : k === 'stage' ? STAGES.indexOf(s.stage) : s[k];
  return rows.slice().sort((a, b) => { const x = val(a), y = val(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * d; });
}
function buildFilters() {
  const n = k => S.filter(s => s.stage === k).length;
  const all = () => st.stages.length === STAGES.length, draw = () => { $('stg').innerHTML = [['전체', S.length], ...STAGES.map(k => [k, n(k)])].map(([k, c]) => `<button data-st="${esc(k)}" aria-pressed="${k === '전체' ? all() : !all() && st.stages.includes(k)}">${esc(k)} ${c}</button>`).join(''); };
  draw();
  $('stg').onclick = e => { const b = e.target.closest('button'); if (!b) return; st.stages = b.dataset.st === '전체' ? [...STAGES] : [b.dataset.st]; draw(); changed(); };
  const sds = [...new Set(S.map(s => s.sido))].sort((a, b) => S.filter(s => s.sido === b).length - S.filter(s => s.sido === a).length);
  $('sd').innerHTML = ['전체', ...sds].map(k => `<option value="${esc(k)}">${k === '전체' ? '시 · 도 전체' : esc(k)}</option>`).join('');
  $('sd').value = sds.includes(st.sido) ? st.sido : '전체';
  $('q').value = st.q;
  $('fav').setAttribute('aria-pressed', st.fav);
}
function changed() { shown = FIRST; store.set('filters', {stages: st.stages, sido: st.sido, fav: st.fav, q: st.q, sort: st.sort, dir: st.dir}); renderList(); drawMap(); }
$('sd').onchange = () => { st.sido = $('sd').value; changed(); };
$('q').oninput = () => { st.q = $('q').value; changed(); };
$('fav').onclick = () => { st.fav = !st.fav; $('fav').setAttribute('aria-pressed', st.fav); changed(); };
document.querySelectorAll('th button').forEach(b => b.onclick = () => { const k = b.dataset.k; st.dir = st.sort === k ? -st.dir : (k === 'name' || k === 'sido' ? 1 : -1); st.sort = k; changed(); });

function dateCell(v) { return v ? esc(v.slice(2).replace(/-/g, '.')) : ''; }
function row(s) {
  const f = v => fmt(v, v % 1 ? 1 : 0), sub = s.headroomSubs ? Object.entries(s.headroomSubs).map(([k, v]) => `${esc(k)} ${v ? fmt(v) : '–'}`).join(' · ') : '';
  const basis = [s.capMw != null && s.capIt != null ? `IT ${f(s.capIt)}` : '', s.capMw == null ? 'IT 기준' : s.capBasis === '수전' ? '수전 기준' : s.capBasis && s.capBasis !== '미표기' ? `${esc(s.capBasis)} 기준` : '기준 미표기', s.capAuto ? '기사 제목' : ''].filter(Boolean).join(' · ');
  const day = v => v ? esc(v) : '–';
  return `<tr class="r${s.id === openId ? ' open' : ''}" data-id="${esc(s.id)}">
    <td><button class="star" aria-label="관심 표시" aria-pressed="${stars.has(s.id)}" data-star="${esc(s.id)}">${stars.has(s.id) ? '★' : '☆'}</button></td>
    <td><span class="nm">${esc(s.name)}</span>${s.kind !== '신축' ? `<span class="tag">${esc(s.kind)}</span>` : ''}<small>대지 ${s.plot ? fmt(s.plot) + '㎡' : '–'}${s.zone ? ' · ' + esc(s.zone) : ''}</small></td>
    <td>${esc(s.sido)} ${esc(s.sgg)}<small>${esc(s.dong)}</small></td>
    <td class="n">${capOf(s) != null ? `<b>${f(capOf(s))}</b><small>${basis}${s.capConf === 'low' ? ' · <span class="lo">근거 약함</span>' : ''}</small>` : ''}</td>
    <td class="n">${s.headroom ? `<span class="g">${fmt(s.headroom)}</span>` : s.headroom === 0 ? '–' : ''}${sub ? `<small>${sub}</small>` : ''}</td>
    <td class="n num">${fmt(s.area)}</td>
    <td class="dt">${day(s.permit)}</td><td class="dt">${day(s.start)}</td><td class="dt">${day(s.done)}</td>
    <td><span class="st ${ST[s.stage]}">${esc(s.stage)}</span></td></tr>` + (s.id === openId ? detail(s) : '');
}
function links(xs) { return xs.length ? `<ul>${xs.map(x => `<li><a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a> <span class="small mut">${esc(brief(x.o))} ${esc((x.d || '').slice(0, 10))}</span></li>`).join('')}</ul>` : '<p class="small mut">없음</p>'; }
function detail(s) {
  const memo = store.get('memo.' + s.id, '');
  const subs = s.headroomSubs ? Object.entries(s.headroomSubs).map(([k, v]) => `${esc(k)} ${v ? fmt(v) + 'MW' : '여유 없음'}`).join(', ') : '정보 없음';
  return `<tr class="det"><td colspan="10"><div class="det-g">
    <div><h4>용량 근거</h4>${s.capText ? `<p>${esc(s.capText)}</p>` : c0(s)}${s.capNote ? `<p class="small">${esc(s.capNote)}</p>` : ''}${s.capChecked ? `<p class="small mut">마지막 확인 ${esc(s.capChecked)}</p>` : ''}${links(s.capSrc)}</div>
    <div><h4>사업장</h4><p class="small">${esc(s.addr)}<br>허가 ${esc(s.permit || '–')} · 착공 ${esc(s.start || '–')} · 준공 ${esc(s.done || '–')}<br>용도지역 ${esc(s.zone || '–')} · 대지 ${fmt(s.plot)}㎡ · 용적률 ${fmt(s.far, 1)}%<br>데이터센터 층 연면적 ${fmt(s.dcArea)}㎡ (${s.area ? Math.round(s.dcArea / s.area * 100) : '–'}%)<br>관할 345kV 변전소: ${subs}</p>
      <p class="small"><a href="https://map.kakao.com/?q=${encodeURIComponent(s.addr)}" target="_blank" rel="noopener">카카오맵에서 위치 보기</a></p></div>
    <div><h4>관련 기사</h4>${links(s.news)}</div>
    <div><h4>내 메모</h4><textarea id="memo-${esc(s.id)}" data-memo="${esc(s.id)}" placeholder="딜 진행 상황, 연락처, 확인할 것 …">${esc(memo)}</textarea><p class="small mut">이 브라우저에만 저장됩니다.</p></div>
  </div></td></tr>`;
}
function c0(s) { return capOf(s) != null ? `<p>${esc(capLabel(s))} MW (${esc(s.capBasis || '기준 미표기')})</p>` : '<p class="small mut">확인된 용량 없음</p>'; }
function renderList() {
  const rows = sorted(filtered());
  $('cnt').textContent = `${rows.length}건 / 전체 ${S.length}건`;
  $('tb').innerHTML = rows.slice(0, shown).map(row).join('') || `<tr><td colspan="10" class="mut">조건에 맞는 건이 없습니다.</td></tr>`;
  $('more').hidden = rows.length <= shown;
  $('more').textContent = `${rows.length - shown}건 더 보기`;
  document.querySelectorAll('th button').forEach(b => { const on = b.dataset.k === st.sort; b.textContent = b.textContent.replace(/ [↑↓]$/, '') + (on ? (st.dir > 0 ? ' ↑' : ' ↓') : ''); b.closest('th').setAttribute('aria-sort', on ? (st.dir > 0 ? 'ascending' : 'descending') : 'none'); });
}
$('more').onclick = () => { shown += 100; renderList(); };
function openRow(id, scroll) {
  openId = openId === id && !scroll ? null : id;
  if (scroll) { const rows = sorted(filtered()); const i = rows.findIndex(s => s.id === id); if (i < 0) { st.stages = [...STAGES]; st.sido = '전체'; st.fav = false; st.q = ''; buildFilters(); } const j = sorted(filtered()).findIndex(s => s.id === id); if (j >= shown) shown = j + 10; }
  renderList(); drawMap();
  if (scroll) document.querySelector(`tr.r[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
}
$('tb').addEventListener('click', e => {
  const sb = e.target.closest('[data-star]');
  if (sb) { const id = sb.dataset.star; stars.has(id) ? stars.delete(id) : stars.add(id); store.set('stars', [...stars]); sb.setAttribute('aria-pressed', stars.has(id)); sb.textContent = stars.has(id) ? '★' : '☆'; if (st.fav) renderList(); e.stopPropagation(); return; }
  if (e.target.closest('tr.det') || e.target.closest('a')) return;
  const tr = e.target.closest('tr.r'); if (tr) openRow(tr.dataset.id, false);
});
$('tb').addEventListener('input', e => { const id = e.target.dataset.memo; if (id) store.set('memo.' + id, e.target.value); });

const COLS = [['건물명', s => s.name], ['구분', s => s.kind], ['시도', s => s.sido], ['시군구', s => s.sgg], ['주소', s => s.addr], ['용량MW', s => s.capMw], ['IT MW', s => s.capIt], ['용량기준', s => s.capBasis], ['용량설명', s => s.capText], ['변전소여유MW', s => s.headroom], ['연면적㎡', s => s.area], ['허가', s => s.permit], ['착공', s => s.start], ['준공', s => s.done], ['단계', s => s.stage], ['관심', s => stars.has(s.id) ? '★' : ''], ['내 메모', s => store.get('memo.' + s.id, '')], ['기사', s => (s.news[0] || {}).u]];
$('csv').onclick = async () => {
  const q = v => { v = v == null ? '' : String(v); return v.replace(/[\t\r\n]+/g, ' '); };
  const rows = sorted(filtered());
  const t = [COLS.map(c => c[0]).join('\t'), ...rows.map(s => COLS.map(c => q(c[1](s))).join('\t'))].join('\n');
  try { await navigator.clipboard.writeText(t); toast(`${rows.length}건을 복사했습니다. 엑셀에 붙여 넣으세요.`); } catch { toast('복사가 막혔습니다. 브라우저 권한을 확인하세요.'); }
};
addEventListener('claude:export', e => e.detail.setRows('#tbl', sorted(filtered()).map(s => Object.fromEntries(COLS.map(c => [c[0], String(c[1](s) ?? '')])))));

/* ---------- 준공 예정 ---------- */
const REG = {서울: '수도권', 인천: '수도권', 경기: '수도권', 대전: '충청', 세종: '충청', 충북: '충청', 충남: '충청', 전북: '호남', 전남광주: '호남', 부산: '영남', 대구: '영남', 울산: '영남', 경북: '영남', 경남: '영남', 강원: '강원', 제주: '제주'};
const REGS = ['수도권', '충청', '영남', '호남', '강원', '제주'];
let pm = 'n', pre = false;
const mon = (a, b) => (new Date(b) - new Date(a)) / 864e5 / 30.44;
const addM = (iso, m) => { const d = new Date(iso); d.setDate(d.getDate() + Math.round(m * 30.44)); return d; };
const med = xs => { const a = xs.slice().sort((x, y) => x - y), n = a.length; return n ? (n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2) : null; };
function pipeStats() {
  const done = S.filter(s => s.start && s.done);
  return {
    nw: med(done.filter(s => s.kind === '신축').map(s => mon(s.start, s.done))), nwN: done.filter(s => s.kind === '신축').length,
    ot: med(done.filter(s => s.kind !== '신축').map(s => mon(s.start, s.done))), otN: done.filter(s => s.kind !== '신축').length,
    ps: med(S.filter(s => s.permit && s.start).map(s => mon(s.permit, s.start)))
  };
}
function renderPipe() {
  const P = pipeStats(), dur = +$('pipeDur').value, now = new Date(today), y0 = now.getFullYear();
  const yrs = [y0 + 1, y0 + 2], cols = [['late', '예정일 지남'], ...yrs.map(y => [String(y), `${y}년`]), ['later', `${y0 + 3}년 이후`]];
  if (!pre) cols.push(['pre', '착공 전(시점 미정)']);
  const val = s => pm === 'n' ? 1 : pm === 'area' ? (s.area || 0) / 1e4 : (s.capMw || 0);
  const cell = {}, add = (r, c, s) => { const k = r + '|' + c; (cell[k] = cell[k] || {v: 0, s: []}).v += val(s); cell[k].s.push(s); };
  S.filter(s => s.stage !== '준공').forEach(s => {
    const r = REG[s.sido] || s.sido; let start = s.start;
    if (!start) { if (!pre) return add(r, 'pre', s); const g = addM(s.permit, P.ps); start = (g < now ? now : g).toISOString().slice(0, 10); }
    const end = addM(start, s.kind === '신축' ? dur : P.ot), y = end.getFullYear();
    add(r, end < now ? 'late' : y <= y0 + 1 ? String(y0 + 1) : y === y0 + 2 ? String(y0 + 2) : 'later', s);
  });
  const regs = REGS.filter(r => cols.some(([c]) => cell[r + '|' + c]));
  const tot = c => regs.reduce((t, r) => t + (cell[r + '|' + c]?.v || 0), 0);
  const mx = Math.max(1, ...regs.flatMap(r => cols.map(([c]) => cell[r + '|' + c]?.v || 0)));
  const dg = pm === 'area' ? 1 : 0, u = pm === 'n' ? '곳' : pm === 'area' ? '만㎡' : 'MW';
  const box = (r, c) => { const o = cell[r + '|' + c], v = o?.v || 0; return `<div class="c ${c === 'late' ? 'late' : c === 'pre' ? 'pre' : ''}${v ? '' : ' z'}" data-cell="${esc(r + '|' + c)}"><i style="width:${v / mx * 100}%"></i><b>${v ? fmt(v, dg) : '–'}</b></div>`; };
  $('pm').style.setProperty('--c', cols.length);
  $('pm').innerHTML = `<div class="r h"><span>권역</span>${cols.map(([, l]) => `<span>${esc(l)}</span>`).join('')}</div>` +
    regs.map(r => `<div class="r"><b>${esc(r)}</b>${cols.map(([c]) => box(r, c)).join('')}</div>`).join('') +
    `<div class="r t"><span>합계(${u})</span>${cols.map(([c]) => `<div class="c"><b>${fmt(tot(c), dg)}</b></div>`).join('')}</div>`;
  $('pm').onpointermove = e => { const k = e.target.closest('[data-cell]')?.dataset.cell, o = k && cell[k]; if (!o) return hideTip(); const [r, c] = k.split('|'); const nm = [...new Set(o.s.map(s => s.name))]; showTip(e, `<b>${esc(r)} · ${esc(cols.find(x => x[0] === c)[1])}</b> ${fmt(o.v, dg)}${u}<br>${nm.slice(0, 8).map(esc).join('<br>')}${nm.length > 8 ? `<br>외 ${nm.length - 8}곳` : ''}`); };
  $('pm').onpointerleave = hideTip;
  const near = yrs.reduce((t, y) => t + regs.reduce((a, r) => a + (cell[r + '|' + y]?.s.length || 0), 0), 0);
  const nearCap = yrs.reduce((t, y) => t + (cell['수도권|' + y]?.s.length || 0), 0);
  $('pipeH').textContent = `${yrs[0]}~${yrs[1]}년 준공 예상 ${near}곳, 그중 수도권 ${nearCap}곳${pre ? '(착공 전 포함)' : ''}`;
  $('pipeDurL').textContent = `신축 공사 기간 가정 ${dur}개월 (실제 준공 ${P.nwN}건 중위값 ${fmt(P.nw, 1)}개월)`;
  $('pipeNote').textContent = `착공일에 공사 기간을 더해 추정한 값입니다(대장에는 준공 예정일이 없음). 증축 · 대수선 · 용도변경은 실제 중위값 ${fmt(P.ot, 1)}개월(${P.otN}건)을 씁니다. '예정일 지남'은 추정 준공일이 오늘보다 앞선 공사 중 사업장으로, 지연됐거나 사용승인이 아직 대장에 안 올라온 곳입니다.${pre ? ` 착공 전은 허가 후 ${fmt(P.ps, 1)}개월(중위값)에 착공한다고 보고, 그 날짜가 이미 지났으면 오늘 착공으로 봅니다.` : ''} 확인 용량은 용량(MW)이 확인된 사업장만 더한 값(수전 · 기준 미표기 섞임, IT 전용 값 제외). 시장 참고: CBRE 집계(2026.7) 수도권 공급 예정 물량의 선임차 완료 비율 2027년 16.0%, 2028년 23.5%(블록미디어).`;
}
document.querySelectorAll('[data-pm]').forEach(b => b.onclick = () => { pm = b.dataset.pm; document.querySelectorAll('[data-pm]').forEach(x => x.setAttribute('aria-pressed', x === b)); renderPipe(); });
$('pipePre').onclick = () => { pre = !pre; $('pipePre').setAttribute('aria-pressed', pre); renderPipe(); };
$('pipeDur').oninput = () => { if (S.length) renderPipe(); };

/* ---------- 장기 미착공 ---------- */
let sm = 12, stN = 8;
const since = s => mon(s.permit, today);
const LV = m => m >= 36 ? ['c', '3년 경과 · 허가 유효 확인'] : m >= 24 ? ['b', '2년 경과 · 연기 여부 확인'] : ['a', '2년 미만'];
function renderStall() {
  const seen = {}, rows = [];
  S.filter(s => s.stage === '착공 전' && s.permit).forEach(s => { const k = s.name + '|' + s.permit; if (seen[k]) { seen[k].dup++; return; } rows.push(seen[k] = {s, m: since(s), dup: 0}); });
  rows.sort((a, b) => b.m - a.m);
  const B = [['6개월 미만', 0, 6, 'lt'], ['6개월~1년', 6, 12, 'lt'], ['1~2년', 12, 24, 'md'], ['2~3년', 24, 36, 'hi'], ['3년 이상', 36, 1e9, 'hi']];
  const cnt = B.map(([, lo, hi]) => rows.filter(r => r.m >= lo && r.m < hi).length), mxc = Math.max(1, ...cnt);
  $('stallG').innerHTML = B.map(([l, , , c], i) => `<div class="rw"><b>${esc(l)}</b><div class="br ${c}"><i style="width:${cnt[i] / mxc * 100}%"></i><span>${cnt[i]}곳</span></div></div>`).join('');
  const over = rows.filter(r => r.m >= sm), y1 = rows.filter(r => r.m >= 12), y2 = rows.filter(r => r.m >= 24);
  $('stallH').textContent = `허가 후 1년 넘게 착공 기록이 없는 곳 ${y1.length}곳, 그중 ${y2.length}곳은 2년 경과`;
  const cap = y1.reduce((t, r) => t + (r.s.capMw || 0), 0), z = y1.filter(r => r.s.headroom === 0).length;
  $('stallN').textContent = `1년 넘은 ${y1.length}곳 중 ${z}곳은 관할 변전소에 남은 여유가 없습니다. 확인 용량 합 ${fmt(cap)}MW(수전 · 기준 미표기 섞임). 같은 건물의 동일 허가는 한 곳으로 셉니다. 착공 신고가 대장에 늦게 올라오거나 허가 변경으로 기한이 다시 계산되는 경우가 있어, 실제 상태는 세움터에서 확인해야 합니다.`;
  $('stallMore').hidden = over.length <= stN; $('stallMore').textContent = `${over.length - stN}곳 더 보기`;
  $('stallB').innerHTML = over.slice(0, stN).map(({s, m, dup}) => {
    const [c, t] = LV(m), n = s.news.slice().sort((a, b) => (b.d || '').localeCompare(a.d || ''))[0];
    return `<tr><td><a href="#list" data-go="${esc(s.id)}"><b>${esc(s.name)}</b></a>${dup ? ` <span class="small mut">외 ${dup}건</span>` : ''}${s.kind !== '신축' ? `<span class="tag">${esc(s.kind)}</span>` : ''}</td><td>${esc(s.sido)} ${esc(s.sgg)}</td><td class="dt">${dateCell(s.permit)}</td><td class="n"><b>${Math.floor(m)}</b></td><td><span class="lv ${c}">${esc(t)}</span></td><td class="n">${esc(capLabel(s))}</td><td class="n">${s.headroom == null ? '' : s.headroom ? fmt(s.headroom) : '–'}</td><td class="small">${n ? `<a href="${esc(n.u)}" target="_blank" rel="noopener">${esc((n.d || '').slice(0, 7))} ${esc(n.t.length > 34 ? n.t.slice(0, 34) + '…' : n.t)}</a>` : ''}</td></tr>`;
  }).join('') || `<tr><td colspan="8" class="mut">해당하는 곳이 없습니다.</td></tr>`;
}
document.querySelectorAll('[data-sm]').forEach(b => b.onclick = () => { sm = +b.dataset.sm; stN = 8; document.querySelectorAll('[data-sm]').forEach(x => x.setAttribute('aria-pressed', x === b)); renderStall(); });
$('stallMore').onclick = () => { stN = 999; renderStall(); };
$('stallB').addEventListener('click', e => { const a = e.target.closest('[data-go]'); if (!a) return; e.preventDefault(); openRow(a.dataset.go, true); });

/* ---------- 계통 대기 ---------- */
let subMode = 'ok', subN = 8;
// 출처는 기관 · 매체 이름만: 날짜와 괄호 설명을 뗀다
function brief(o) { return String(o || '').split(/ \d{4}-|\(| - /)[0].trim(); }
function srcLink(x) { return `<a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(brief(x.o))}</a>`; }
function renderGrid() {
  const F = R.funnel, top = F.steps[0], last = F.steps[F.steps.length - 1];
  $('gridH').textContent = `수도권 데이터센터 전력 신청 ${fmt(top.n)}건 중 최종 승인 ${fmt(last.n)}건`;
  $('gridSub').textContent = `${F.title}, ${F.period}. 건수 기준 ${fmt(last.n / top.n * 100, 1)}%(${last.n} ÷ ${top.n}), 용량 기준 ${fmt(last.mw / top.mw * 100, 1)}%(${fmt(last.mw)}MW ÷ ${fmt(top.mw)}MW).`;
  $('fnH').textContent = `전력계통영향평가 단계별 통과(${F.period})`;
  const bar = (o, cls) => { const w = o.n / top.n * 100; return `<div class="rw"><div class="lab">${esc(o.k)} <b>${fmt(o.n)}건</b><small>${fmt(w, 1)}%${o.mw ? ' · ' + fmt(o.mw) + 'MW' : ''}</small></div><div class="bx${cls ? ' ' + cls : ''}"><i style="width:${w}%"></i></div></div>`; };
  $('fn').innerHTML = F.steps.map(o => bar(o, '')).join('') + bar(F.reject, 'no');
  $('fnSrc').innerHTML = `${esc(F.note || '')}<br>출처: ` + F.src.map(srcLink).join(' · ');
  const cl = {'완료': 'done'};
  $('rules').innerHTML = R.rules.map(r => `<li class="${cl[r.status] || ''}"><div class="d">${esc(r.d)} · <b>${esc(r.status)}</b></div>${r.u ? `<a href="${esc(r.u)}" target="_blank" rel="noopener"><b>${esc(r.t)}</b></a>` : `<b>${esc(r.t)}</b>`}${r.s ? `<div class="small">${esc(r.s)}</div>` : ''}</li>`).join('');
  $('gfig').innerHTML = R.figures.map(f => `<div><b>${esc(f.v)}</b><div class="k">${esc(f.k)}</div><div class="s">${esc(f.sub)}</div><div class="s">${srcLink(f.src)}</div></div>`).join('');
  $('hist').innerHTML = R.history.map(h => `<div><b>${esc(h.period)}</b> · ${esc(h.k)}${h.rate ? ` <b>${esc(h.rate)}</b>` : ''} <span class="small mut">${srcLink(h.src)}</span>${h.ok === false ? ' <span class="tag">원문 미확인</span>' : ''}</div>`).join('');
  renderSubs();
}
function subRows() {
  const A = {}; M.power.subs.forEach(x => { A[x.name] = {name: x.name, hr: x.mw, sido: x.sido, serves: x.serves, sites: [], cap: 0}; });
  S.forEach(s => { if (s.stage === '준공' || !s.headroomSubs) return; Object.keys(s.headroomSubs).forEach(k => { const a = A[k]; if (!a) return; a.sites.push(s); const c = capOf(s); if (c != null) a.cap += c; }); });
  return Object.values(A).sort((a, b) => b.hr - a.hr || b.sites.length - a.sites.length || b.cap - a.cap);
}
function renderSubs() {
  const all = subRows(), ok = all.filter(a => a.hr), no = all.filter(a => !a.hr), rows = subMode === 'ok' ? ok : subMode === 'zero' ? no : all;
  const names = a => [...new Map(a.sites.map(s => [s.name, s])).values()];
  const area = a => a.serves.length ? `${esc(a.serves.slice(0, 4).join(', '))}${a.serves.length > 4 ? ` 외 ${a.serves.length - 4}곳` : ''}` : '';
  $('subB').innerHTML = rows.slice(0, subN).map(a => `<tr><td><b>${esc(a.name)}</b> <span class="small mut">${esc(a.sido)}</span></td><td class="n ${a.hr ? 'ok' : 'zero'}">${a.hr ? fmt(a.hr) : '여유 없음'}</td><td class="small">${area(a)}</td><td class="n">${a.sites.length ? `${a.sites.length}곳` : '없음'}</td><td class="n">${a.cap ? fmt(a.cap) : ''}</td><td class="small">${names(a).slice(0, 3).map(s => `<a href="#list" data-go="${esc(s.id)}">${esc(s.name)}</a>`).join(', ')}${a.sites.length > 3 ? ` 외 ${a.sites.length - Math.min(3, names(a).length)}곳` : ''}</td></tr>`).join('');
  [['subOk', `여유 있음 ${ok.length}`], ['subZero', `여유 없음 ${no.length}`], ['subAll', `전체 ${all.length}`]].forEach(([k, t]) => { $(k).textContent = t; });
  $('subMore').hidden = rows.length <= subN; $('subMore').textContent = `변전소 ${rows.length - subN}곳 더 보기`;
  const open = S.filter(s => s.stage !== '준공'), z = open.filter(s => s.headroom === 0), nz = open.filter(s => s.headroom == null);
  const zc = z.reduce((t, s) => t + (capOf(s) || 0), 0), free = ok.filter(a => !a.sites.length).length;
  $('subH').textContent = `여유 있는 변전소 ${ok.length}곳, 그중 ${free}곳은 관할에 미준공 데이터센터가 없다`;
  $('subNote').textContent = `미준공 ${open.length}곳 중 관할 변전소 여유가 없는 곳 ${z.length}곳(확인 용량 합 약 ${fmt(zc)}MW, 수전 · IT 기준 섞임), 관할 변전소 정보가 없는 곳 ${nz.length}곳. 한 사업장을 여러 변전소가 맡으면 각 변전소에 모두 셉니다. 변전소 이름 옆 시 · 도는 변전소가 있는 곳입니다. 변전소 여유 기준 ${M.power.headroomUpdated}.`;
}
$('subMore').onclick = () => { subN = 999; renderSubs(); };
[['subOk', 'ok'], ['subZero', 'zero'], ['subAll', 'all']].forEach(([k, m], i, xs) => { $(k).onclick = () => { subMode = m; press($(k), xs.filter(x => x[0] !== k).map(x => $(x[0]))); renderSubs(); }; });
$('subB').addEventListener('click', e => { const a = e.target.closest('[data-go]'); if (!a) return; e.preventDefault(); openRow(a.dataset.go, true); });

/* ---------- 전력 ---------- */
function renderPower() {
  const sds = Object.keys(M.ict.sido);
  $('ictSd').innerHTML = ['전국', ...sds].map(k => `<option>${esc(k)}</option>`).join('');
  $('ictSd').value = store.get('ictSd', '전국');
  $('ictSd').onchange = () => { store.set('ictSd', $('ictSd').value); renderIct(); };
  renderIct();
  const g = M.ict.growth, mx = Math.max(...g.items.map(i => i.mw));
  $('grH').textContent = `수도권 최근 1년 +${fmt(g.total, 1)} MW, 상위 ${g.items.length}곳이 ${fmt(g.items.reduce((t, i) => t + i.mw, 0) / g.total * 100)}%`;
  $('gr').innerHTML = g.items.slice().sort((a, b) => b.mw - a.mw).map(i => ({...i, dcs: [...new Set(i.dcs)]})).map(i => `<div class="rw"><span><b>${esc(i.sido)} ${esc(i.sgg)}</b>${i.dcs.length ? `<br><span class="small mut">${esc(i.dcs.slice(0, 2).join(', '))}${i.dcs.length > 2 ? ' 외' : ''}</span>` : ''}</span><div class="br a"><i style="width:${i.mw / mx * 100}%"></i><span>+${fmt(i.mw, 1)} MW</span></div></div>`).join('') +
    `<div class="rw"><span class="mut">그 밖의 지역</span><span class="small mut">${g.rest >= 0 ? '+' : ''}${fmt(g.rest, 1)} MW</span></div>`;

  const P = M.power, cnt = {}; S.forEach(s => { cnt[s.sido] = (cnt[s.sido] || 0) + 1; });
  const sids = Object.keys(P.selfSufficiency).sort((a, b) => (cnt[b] || 0) - (cnt[a] || 0) || P.selfSufficiency[b] - P.selfSufficiency[a]);
  const mS = Math.max(...Object.values(P.selfSufficiency)), mH = Math.max(...Object.values(P.headroomSido));
  $('mx').innerHTML = `<div class="h"><span>시 · 도</span><span>전력자립도(${P.selfYear}년, 점선 100%)</span><span>345kV 변전소 남은 여유</span><span style="text-align:right">인허가</span></div>` +
    sids.map(k => { const s = P.selfSufficiency[k], h = P.headroomSido[k] ?? 0; return `<div class="rw"><b>${esc(k)}</b><div class="br"><i style="width:${s / mS * 100}%"></i><span class="mk" style="left:${100 / mS * 100}%"></span><span>${fmt(s, 0)}%</span></div><div class="br b"><i style="width:${h / mH * 100}%"></i><span>${h ? fmt(h) + ' MW' : '여유 없음'}</span></div><span style="text-align:right;font-weight:600">${cnt[k] || 0}</span></div>`; }).join('');
  const tight = sids.filter(k => (cnt[k] || 0) >= 10 && P.selfSufficiency[k] < 100).map(k => `${k} ${fmt(P.selfSufficiency[k])}%`);
  $('mxNote').textContent = `인허가가 10건 넘게 몰린 곳 중 자립도 100% 미만: ${tight.join(', ') || '없음'}. 자립도 = 지역 발전량 ÷ 지역 판매량. 변전소 여유는 여러 시 · 도를 맡는 변전소를 각 시 · 도에 모두 더한 참고값(기준 ${P.headroomUpdated})이며, 실제 공급 가능 여부는 한전 검토로 정해집니다.`;
}
function renderIct() {
  if (!M) return;
  const k = $('ictSd').value || '전국', ys = k === '전국' ? M.ict.nat : M.ict.sido[k], ms = M.ict.months;
  const svg = $('ictC'), W = svg.clientWidth || 500, H = innerWidth < 601 ? 260 : 440, L = 46, B = 26, T = 22;
  svg.setAttribute('height', H);
  const vals = ys.filter(v => v != null), mx = nice(Math.max(...vals));
  const X = i => L + (W - L - 8) * i / (ms.length - 1), Y = v => T + (H - T - B) * (1 - v / mx);
  let h = '';
  for (const v of ticks(mx)) { h += `<line class="ax" x1="${L}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text>`; }
  ms.forEach((m, i) => { if (m.endsWith('-01') && (+m.slice(0, 4)) % 2 === 0) h += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${m.slice(0, 4)}</text>`; });
  let d = ''; ys.forEach((v, i) => { if (v == null) return; d += (d ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1); });
  const li = ys.length - 1;
  h += `<path class="ln" d="${d}"/><circle cx="${X(li)}" cy="${Y(ys[li])}" r="4" fill="var(--b2)"/><text x="${X(li) - 6}" y="${Y(ys[li]) - 10}" text-anchor="end" style="fill:var(--ink);font-weight:600">${fmt(ys[li])} MW</text>`;
  h += `<line class="hx" id="hx" y1="${T}" y2="${H - B}" style="display:none"/><rect class="hit" x="${L}" y="${T}" width="${W - L}" height="${H - T - B}"/>`;
  h += `<text x="${L - 6}" y="${T - 10}" text-anchor="end" style="font-size:12px">MW</text>`;
  svg.innerHTML = h;
  svg.onpointermove = e => { const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(ms.length - 1, Math.round((e.clientX - r.left - L) / (W - L - 8) * (ms.length - 1)))); const hx = svg.querySelector('#hx'); hx.setAttribute('x1', X(i)); hx.setAttribute('x2', X(i)); hx.style.display = ''; const yo = i >= 12 ? ys[i - 12] : null; showTip(e, `<b>${esc(ms[i])} · ${esc(k)}</b><br>${fmt(ys[i], 1)} MW${yo ? `<br>1년 전보다 ${ys[i] - yo >= 0 ? '+' : ''}${fmt(ys[i] - yo, 1)} MW` : ''}`); };
  svg.onpointerleave = () => { hideTip(); const hx = svg.querySelector('#hx'); if (hx) hx.style.display = 'none'; };
}

/* ---------- 제도 · 기사 ---------- */
let tag = '전체', newsN = 6, tlN = innerWidth < 601 ? 5 : 11;
function renderPolicy() {
  const tags = ['전체', ...new Set(M.timeline.map(t => t.tag))];
  $('tags').innerHTML = tags.map(t => `<button data-tag="${esc(t)}" aria-pressed="${t === tag}">${esc(t)}</button>`).join('');
  $('tags').onclick = e => { const b = e.target.closest('button'); if (!b) return; tag = b.dataset.tag; tlN = 11; renderPolicy(); };
  const cls = {'완료': 'done', '진행 중': 'go'};
  const items = M.timeline.filter(t => tag === '전체' || t.tag === tag).slice().sort((a, b) => b.date.localeCompare(a.date));
  $('tlMore').hidden = items.length <= tlN; $('tlMore').textContent = `${items.length - tlN}건 더 보기`; $('tlMore').onclick = () => { tlN = 999; renderPolicy(); };
  $('tl').innerHTML = items.slice(0, tlN).map(t => `<li class="${cls[t.status] || ''}"><div class="d">${esc(t.date)} · ${esc(t.tag)} · <b>${esc(t.status)}</b></div><a href="${esc(t.url)}" target="_blank" rel="noopener"><b>${esc(t.title)}</b></a><div class="small">${esc(t.summary)} <span class="mut">${esc(brief(t.src))}</span></div></li>`).join('');
  $('zNote').textContent = M.zonesNote;
  $('zones').innerHTML = M.zones.map(z => `<div class="${z.dc ? 'dc' : ''}"><b>${esc(z.name)}</b><div class="small mut">${esc(z.type)} · ${esc(z.date)}</div><div class="small">${esc(z.desc)}</div>${z.dc ? '<div class="small"><b>데이터센터 전력 공급 명시</b></div>' : ''}</div>`).join('');
  renderNews();
}
function renderNews() {
  $('news').innerHTML = M.news.slice(0, newsN).map(n => `<li><a href="${esc(n.u)}" target="_blank" rel="noopener">${esc(n.t)}</a><div class="small mut">${esc(brief(n.o))} · ${esc(n.d.slice(0, 10))}</div></li>`).join('');
  $('newsMore').hidden = newsN >= M.news.length;
}
$('newsMore').onclick = () => { newsN += 20; renderNews(); };
function renderReports(d) {
  const from = new Date(Date.parse(today) - 30 * 864e5).toISOString().slice(0, 10), isNew = r => (r.seen || r.d || '') >= from;
  let n = 5;
  const draw = () => {
    $('rpt').innerHTML = d.items.slice(0, n).map(r => `<li><a href="${esc(r.u)}" target="_blank" rel="noopener">${esc(r.t)}</a>${isNew(r) ? '<span class="tag new">새 리포트</span>' : ''}<div class="small mut">${esc(r.p)} · ${r.d ? esc(r.d) : '발행일 미확인'}${r.f ? ` · <a class="pdf" href="${esc(r.f)}" target="_blank" rel="noopener" aria-label="${esc(r.t)} PDF">PDF 받기</a>` : ''}</div></li>`).join('');
    $('rptMore').hidden = n >= d.items.length; $('rptMore').textContent = `${d.items.length - n}건 더 보기`;
  };
  $('rptMore').onclick = () => { n = 999; draw(); };
  const c = Object.values(d.checked || {}).sort();
  $('rptNote').textContent = `세빌스 · 쿠시먼은 매주 월요일 확인${c.length ? ` (최근 ${c[c.length - 1]})` : ''}, CBRE는 직접 추가`;
  $('reports').hidden = !d.items.length; draw();
}

const seen = new Map(), nav = [...document.querySelectorAll('.top nav a, .tabs a')];
const io = new IntersectionObserver(es => { es.forEach(e => seen.set(e.target.id, e.isIntersecting)); const on = [...document.querySelectorAll('main section')].map(x => x.id).find(id => seen.get(id)); if (on) nav.forEach(a => a.classList.toggle('on', a.hash === '#' + on)); }, {rootMargin: '-90px 0px -55% 0px'});
document.querySelectorAll('main section').forEach(x => io.observe(x));

load().catch(err => { $('upd').textContent = '데이터를 읽지 못했습니다'; $('h1').textContent = '데이터 파일을 읽지 못했습니다'; console.error(err); });
}
