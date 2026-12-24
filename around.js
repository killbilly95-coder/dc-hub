/* 지번 하나의 주변 분석: 반경 500m, 인입경로 추정, 민원 가능성. 사이트(브라우저)와 collectors/around.js(GitHub)가 같은 코드를 쓴다.
   인구 · 주소 변환: SGIS(국가데이터처) API, 학교 · 요양시설: data/schools.json · data/care.json */
(function (root) {
  'use strict';
  const API = 'https://sgisapi.mods.go.kr/OpenAPI3', RAD = 500, STEP = 20;
  const val = v => v == null || v === 'null' || v === '' ? null : v;
  const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return isNaN(n) ? null : n; };   // 5 미만은 N/A로 가려져 온다
  const wait = ms => new Promise(r => setTimeout(r, ms));

  /* 위경도 → UTM-K(EPSG:5179) */
  function utmk(lon, lat) {
    const a = 6378137, f = 1 / 298.257222101, e = f * (2 - f), ep = e / (1 - e), k = .9996, R = Math.PI / 180;
    const M = p => a * ((1 - e / 4 - 3 * e * e / 64 - 5 * e ** 3 / 256) * p - (3 * e / 8 + 3 * e * e / 32 + 45 * e ** 3 / 1024) * Math.sin(2 * p) + (15 * e * e / 256 + 45 * e ** 3 / 1024) * Math.sin(4 * p) - 35 * e ** 3 / 3072 * Math.sin(6 * p));
    const p = lat * R, N = a / Math.sqrt(1 - e * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = ep * Math.cos(p) ** 2, A = (lon - 127.5) * R * Math.cos(p);
    return [1e6 + k * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep) * A ** 5 / 120),
      2e6 + k * (M(p) - M(38 * R) + N * Math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24))];
  }
  function meters(a, b) {   // [경도, 위도] 두 점 사이 직선거리(m)
    const R = Math.PI / 180, h = Math.sin((b[1] - a[1]) * R / 2) ** 2 + Math.cos(a[1] * R) * Math.cos(b[1] * R) * Math.sin((b[0] - a[0]) * R / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(h));
  }

  /* SGIS 접속. 토큰은 자동으로 받고, 만료되면 다시 받는다 */
  function client(key, secret, opt = {}) {
    const base = opt.base || API, waits = opt.waits || [0, 700, 2500, 6000];
    let token = null, calls = 0;
    const hide = t => [key, secret, token].reduce((s, k) => k ? s.split(k).join('<KEY>') : s, String(t));
    async function get(path, params) {
      let last = '';
      for (const w of waits) {
        if (w) await wait(w);
        try {
          calls++;
          const r = await fetch(`${base}/${path}?${new URLSearchParams(params)}`, {signal: AbortSignal.timeout(opt.timeout || 25000)});
          return await r.json();
        } catch (e) { last = e.cause?.code || e.name + ' ' + e.message; }
      }
      throw new Error(hide(`SGIS 접속 실패: ${path} ${last}`));
    }
    const login = () => token = token || get('auth/authentication.json', {consumer_key: key, consumer_secret: secret}).then(d => {
      if (String(d.errCd) !== '0') { const e = new Error(hide(`SGIS 인증 실패: ${d.errMsg}`)); e.auth = true; throw e; }
      return d.result.accessToken;
    });
    async function call(path, params = {}) {
      for (let i = 0; i < 2; i++) {
        const t = await login(), d = await get(path, {...params, accessToken: t}), c = String(d.errCd ?? '0');
        if (c === '0') return d.features || d.result || [];
        if (c === '-100' || (c === '-200' && path.startsWith('addr/'))) return [];     // 결과 없음, 읽을 수 없는 주소
        if (c === '-401' && !i) { token = null; continue; }
        const e = new Error(hide(`SGIS ${path}: ${c} ${d.errMsg}`)); e.code = c; throw e;
      }
    }
    return {call, get calls() { return calls; }};
  }

  /* 최근 바뀐 행정구역 이름을 SGIS가 모를 때를 대비해 옛 이름으로도 찾는다 */
  function names(addr) {
    const a = addr.trim().replace(/\s+/g, ' ').replace(/번지$/, ''), out = [a], add = s => { if (!out.includes(s)) out.push(s); };
    if (/^전남광주통합특별시/.test(a)) ['전라남도', '광주광역시'].forEach(x => add(a.replace('전남광주통합특별시', x)));
    if (/인천\S* 서해구/.test(a)) add(a.replace('서해구', '서구'));
    if (/인천\S* 검단구/.test(a)) add(a.replace('검단구', '서구'));
    if (/인천\S* 제물포구/.test(a)) ['중구', '동구'].forEach(x => add(a.replace('제물포구', x)));
    if (/인천\S* 영종구/.test(a)) add(a.replace('영종구', '중구'));
    if (/화성시 \S+구 /.test(a)) add(a.replace(/화성시 \S+구 /, '화성시 '));
    return out;
  }
  /* 지번 또는 도로명 → 좌표. 번지까지 맞은 것만 exact */
  async function geocode(api, addr) {
    const lot = addr.match(/(\S+[동리가로]\d*가?)\s+(산\s*)?(\d+)(?:-(\d+))?\s*(?:번지)?$/), road = /(로|길)\s+(지하\s*)?\d+(-\d+)?$/.test(addr);
    let near = null;
    for (const q of names(addr)) {
      const r = await api.call('addr/geocodewgs84.json', {address: q, resultcount: 10}), rows = r.resultdata || r.resultData || [];
      for (const x of rows) {
        const lon = num(x.x ?? x.X), lat = num(x.y ?? x.Y);
        if (lon == null || lat == null || lon < 124 || lon > 132 || lat < 33 || lat > 39) continue;
        const main = num(val(x.jibun_main_no)), sub = num(val(x.jibun_sub_no)) || 0, place = [val(x.leg_nm), val(x.ri_nm)].filter(Boolean).join(' ');
        const hit = !road && lot ? main === +lot[3] && sub === +(lot[4] || 0) && place.includes(lot[1]) : road && val(x.road_nm_main_no) != null && String(r.matching ?? '0') === '0';
        const o = {lon: +lon.toFixed(6), lat: +lat.toFixed(6), exact: !!hit, sido: val(x.sido_nm), sgg: val(x.sgg_nm), dong: place, adm: val(x.adm_cd), admNm: val(x.adm_nm)};
        if (hit) return o;
        near = near || o;
      }
    }
    return near;
  }

  /* 반경 500m 거주 인원: 집계구 인구를 원과 겹친 넓이만큼 나눠 더한 추정치 */
  const rings = g => g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
  const area = r => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return Math.abs(s / 2); };
  const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  const inPoly = (p, x, y) => inRing(p[0], x, y) && !p.slice(1).some(h => inRing(h, x, y));
  function shares(features, x0, y0, rad = RAD) {
    const pts = [];
    for (let x = x0 - rad + STEP / 2; x < x0 + rad; x += STEP) for (let y = y0 - rad + STEP / 2; y < y0 + rad; y += STEP) if ((x - x0) ** 2 + (y - y0) ** 2 <= rad * rad) pts.push([x, y]);
    let land = 0;
    const list = features.map(f => {
      const ps = rings(f.geometry), tot = ps.reduce((t, p) => t + area(p[0]) - p.slice(1).reduce((s, h) => s + area(h), 0), 0);
      const n = pts.filter(([x, y]) => ps.some(p => inPoly(p, x, y))).length;
      land += n;
      return {cd: String(f.properties.adm_cd), share: tot ? Math.min(1, n * STEP * STEP / tot) : 0, n};
    }).filter(o => o.n);
    return {list, land: land / pts.length};
  }
  async function people(api, lon, lat, years, cache = {}) {
    const [x, y] = utmk(lon, lat), m = RAD + 5;
    const fs = await api.call('boundary/userarea.geojson', {minx: x - m, miny: y - m, maxx: x + m, maxy: y + m, cd: 4});
    const {list, land} = shares(fs, x, y);
    if (!list.length) return null;
    const dongs = [...new Set(list.map(o => o.cd.slice(0, 8)))];
    for (const yr of years) {
      const pop = {};
      for (const d of dongs) {
        const k = yr + d;
        cache[k] = cache[k] || api.call('stats/population.json', {year: yr, adm_cd: d, low_search: 1});
        for (const r of await cache[k]) pop[r.adm_cd] = r.tot_ppltn;
      }
      const known = list.filter(o => o.cd in pop), all = list.reduce((t, o) => t + o.n, 0);
      if (known.reduce((t, o) => t + o.n, 0) < all * .9) continue;       // 경계와 인구의 기준연도가 안 맞으면 앞 연도로
      return {pop: Math.round(known.reduce((t, o) => t + (num(pop[o.cd]) || 0) * o.share, 0)), year: yr, land: +land.toFixed(2)};
    }
    return null;
  }

  /* 가까운 학교 · 요양시설. lonAt · latAt은 배열에서 경도 · 위도의 자리 */
  function near(rows, lon, lat, lonAt, latAt, max = 1000) {
    const dy = max / 110000, dx = dy / Math.cos(lat * Math.PI / 180);
    return rows.filter(r => r[lonAt] != null && Math.abs(r[lonAt] - lon) < dx && Math.abs(r[latAt] - lat) < dy)
      .map(r => ({r, m: Math.round(meters([lon, lat], [r[lonAt], r[latAt]]))})).filter(o => o.m <= max).sort((a, b) => a.m - b.m);
  }

  /* 인입경로 추정: 가까운 154kV 변전소에서 사업지까지 이은 직선. 실제 선로는 도로를 따라 돌아가고 다른 변전소에서 올 수도 있다 */
  const WIDE = 200;
  function fromLine(line, p) {   // 점에서 꺾은선까지의 거리(m)
    const kx = 111320 * Math.cos(p[1] * Math.PI / 180), ky = 110950, xy = line.map(q => [(q[0] - p[0]) * kx, (q[1] - p[1]) * ky]);
    let d = Infinity;
    for (let i = 1; i < xy.length; i++) {
      const [x1, y1] = xy[i - 1], dx = xy[i][0] - x1, dy = xy[i][1] - y1, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / l)) : 0;
      d = Math.min(d, Math.hypot(x1 + u * dx, y1 + u * dy));
    }
    return d;
  }
  const stations = (subs, lon, lat, n = 5) => subs.map(r => ({s: r[0] || '이름 미확인', lon: r[1], lat: r[2], m: Math.round(meters([lon, lat], [r[1], r[2]]))})).sort((a, b) => a.m - b.m).slice(0, n);
  function route(line, schools, care) {
    let m = 0; for (let i = 1; i < line.length; i++) m += meters(line[i - 1], line[i]);
    const x = line.map(p => p[0]), y = line.map(p => p[1]), g = .004, hit = [];
    const add = (rows, i, j) => rows.forEach(r => {
      if (!r[i] || r[i] < Math.min(...x) - g || r[i] > Math.max(...x) + g || r[j] < Math.min(...y) - g || r[j] > Math.max(...y) + g) return;
      const d = fromLine(line, [r[i], r[j]]); if (d <= WIDE) hit.push([r[0], r[1], Math.round(d)]);
    });
    add(schools, 3, 4); if (care) add(care, 4, 5);
    return {m: Math.round(m), hit: hit.sort((a, b) => a[2] - b[2])};
  }

  /* 민원 가능성. 다섯 항목 100점. 민원 · 반대 · 소송이 보도된 곳은 점수와 관계없이 상 */
  const CUT = {hi: 55, mid: 30};
  const ko = n => Math.round(n).toLocaleString('ko-KR');
  function zoneOf(z) {
    z = z || '';
    if (/주거/.test(z)) return [15, z];
    if (/준공업/.test(z)) return [6, z];
    if (/공업|산업단지/.test(z)) return [0, z];
    if (/상업/.test(z)) return [9, z];
    if (/녹지|관리지역|농림|자연환경/.test(z)) return [8, z];
    return [8, '확인 전'];
  }
  // o: {pop, near: 가장 가까운 학교 · 요양시설 {name, m} 또는 null, route: {s, m, hit, known}, zone, mw, gfa, reported}
  function risk(o) {
    const f = [], add = (t, s, max, why) => f.push({t, s, max, why}), none = (t, max, why) => add(t, null, max, why || '확인 전');
    if (o.pop != null) add('반경 500m 거주 인원', o.pop >= 5000 ? 35 : o.pop >= 2000 ? 26 : o.pop >= 500 ? 17 : o.pop >= 100 ? 8 : 0, 35, `약 ${ko(o.pop)}명`); else none('반경 500m 거주 인원', 35);
    if (o.near !== undefined) add('가장 가까운 학교 · 요양시설', !o.near ? 0 : o.near.m <= 200 ? 20 : o.near.m <= 500 ? 12 : 4, 20, o.near ? `${o.near.name} ${ko(o.near.m)}m` : '1km 안에 없음'); else none('가장 가까운 학교 · 요양시설', 20);
    const r = o.route;
    if (r?.part) none('인입경로(추정)', 15, `${r.s}변전소에서 약 ${(r.m / 1000).toFixed(1)}km, 요양시설 확인 전`);
    else if (r) add(`인입경로(${r.known ? '확인된 경로' : '추정'})`, (r.m <= 1000 ? 3 : r.m <= 3000 ? 6 : 9) + (!r.hit?.length ? 0 : r.hit.length <= 2 ? 3 : 6), 15, `${r.s}변전소에서 약 ${(r.m / 1000).toFixed(1)}km${r.hit ? `, 경로 ${WIDE}m 안 학교 · 요양시설 ${r.hit.length}곳` : ''}`); else none('인입경로', 15);
    const z = zoneOf(o.zone); add('용도지역', z[0], 15, z[1]);
    const big = o.mw >= 40 || o.gfa >= 40000, mid = o.mw >= 10 || o.gfa >= 15000;
    add('규모', big ? 15 : mid ? 8 : 3, 15, [o.mw ? `${o.mw}MW` : '', o.gfa ? `연면적 ${ko(o.gfa)}㎡` : ''].filter(Boolean).join(' · ') || '확인 전');
    const full = f.every(x => x.s != null), score = f.reduce((t, x) => t + (x.s || 0), 0);
    return {lv: o.reported ? '상' : !full ? '확인 전' : score >= CUT.hi ? '상' : score >= CUT.mid ? '중' : '하', score: full ? score : null, f, reported: o.reported || null};
  }

  const lib = {client, geocode, people, near, stations, route, risk, utmk, meters, shares, names, RAD, WIDE, CUT};
  if (typeof module === 'object' && module.exports) module.exports = lib; else root.Around = lib;
})(typeof globalThis === 'object' ? globalThis : this);
