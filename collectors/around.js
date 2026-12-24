/* 사업장 주변 500m(거주 인원 · 학교 · 요양시설)와 인입경로 추정 → data/around.json, 요양시설 좌표 → data/care.json

환경변수 SGIS_KEY(서비스 ID), SGIS_SECRET(보안 Key). 없으면 아무것도 하지 않고 정상으로 끝낸다.
계산은 사이트와 같은 around.js가 한다. 사업장 쪽이 하나라도 접속 실패로 끝나면 around.json은 바꾸지 않는다.
사용: node collectors/around.js [--probe] [--care=13000]   (--care: 한 번에 좌표를 찾을 요양시설 수)
*/
const fs = require('fs'), path = require('path'), A = require('../around.js');
const DATA = path.join(__dirname, '..', 'data'), read = f => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const {SGIS_KEY, SGIS_SECRET, SGIS_API_BASE} = process.env;
const probe = process.argv.includes('--probe'), budget = +(process.argv.find(a => a.startsWith('--care=')) || '=13000').split('=')[1];
const kst = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);

async function pool(xs, n, fn) {
  let i = 0; const run = async () => { while (i < xs.length) { const k = i++; await fn(xs[k], k); } };
  await Promise.all(Array.from({length: n}, run));
}
function saveCare(care) {
  fs.writeFileSync(path.join(DATA, 'care.json'), `{"asOf":"${care.asOf}","rows":[\n${care.rows.map(r => JSON.stringify(r)).join(',\n')}\n]}\n`);
}

async function main() {
  if (!SGIS_KEY || !SGIS_SECRET) return console.log('SGIS_KEY · SGIS_SECRET이 없어 건너뜀');
  const api = A.client(SGIS_KEY.trim(), SGIS_SECRET.trim(), {base: SGIS_API_BASE, timeout: 8000, waits: [0, 300, 700, 1500, 3000, 5000, 8000, 8000]});   // 서버가 접속을 자주 놓쳐 짧게 끊고 여러 번 시도한다
  const sites = read('sites.json'), care = read('care.json'), schools = read('schools.json'), subs = read('subs154.json');
  const by = new Map(); sites.forEach(s => by.has(s.addr) ? 0 : by.set(s.addr, s));
  const list = probe ? [...by.values()].slice(0, 3) : [...by.values()], y = +kst().slice(0, 4), years = [y, y - 1, y - 2, y - 3], cache = {}, pos = {};

  await pool(list, 3, async s => {
    const g = / 블록$/.test(s.addr) ? null : await A.geocode(api, s.addr);
    pos[s.addr] = g?.exact ? {lon: g.lon, lat: g.lat, geo: 'lot', dong: g.admNm} : ['lot', 'near'].includes(s.geo) ? {lon: s.lon, lat: s.lat, geo: s.geo} : null;
  });
  const found = Object.values(pos).filter(Boolean).length;
  console.log(`사업장 주소 ${list.length}곳 중 번지 위치 ${found}곳`, probe ? pos : '');

  if (!probe) {   // 사업장이 있는 시 · 군 · 구부터 좌표를 채우고, 남는 몫으로 다른 지역을 채운다
    const own = new Set(list.flatMap(s => A.names(s.addr).map(a => a.startsWith('세종') ? a.split(' ')[0] : a.split(' ').slice(0, /시$/.test(a.split(' ')[1]) && /구$/.test(a.split(' ')[2]) ? 3 : 2).join(' '))));
    const todo = care.rows.filter(r => r[4] === null).sort((a, b) => own.has(b[3]) - own.has(a[3])).slice(0, budget);
    let ok = 0, bad = 0, stop = null;
    await pool(todo, 4, async r => {
      if (stop) return;
      try { const g = await A.geocode(api, r[2]); if (g?.exact) { r[4] = +g.lon.toFixed(5); r[5] = +g.lat.toFixed(5); ok++; } else { r[4] = r[5] = 0; bad++; } }   // 0: 찾아봤으나 없음
      catch (e) { stop = e.message; }
    });
    saveCare(care);
    console.log(`요양시설 좌표: 이번에 ${ok}곳 찾음, ${bad}곳 못 찾음, 남은 곳 ${care.rows.filter(r => r[4] === null).length}곳${stop ? ` (중단: ${stop})` : ''}`);
  }

  const site = {}, keep = xs => xs.filter((x, i) => x.at(-1) <= 500 || !i);      // 500m 안은 모두, 없으면 가장 가까운 한 곳
  await pool(list, 3, async s => {
    const p = pos[s.addr]; if (!p) return;
    const pp = await A.people(api, p.lon, p.lat, years, cache);
    const sch = A.near(schools.rows, p.lon, p.lat, 3, 4).map(({r, m}) => [r[0], r[1], r[2], m]);
    const old = A.near(care.rows.filter(r => r[4]), p.lon, p.lat, 4, 5).map(({r, m}) => [r[0], r[1], m]);
    const st = A.stations(subs.rows, p.lon, p.lat, 1)[0], rt = A.route([[st.lon, st.lat], [p.lon, p.lat]], schools.rows, care.rows);
    site[s.addr] = {...p, pop: pp?.pop ?? null, year: pp?.year ?? null, land: pp?.land ?? null, sch: keep(sch), care: keep(old), route: {s: st.s, ...rt}};
  });
  const got = Object.values(site), n = got.filter(o => o.pop != null).length;
  console.log(`거주 인원 ${n}/${found}곳, SGIS 호출 ${api.calls}회`);
  if (probe) return console.log(JSON.stringify(site, null, 1));
  if (!n || n < found * .7) throw new Error('거주 인원을 받은 사업장이 너무 적어 저장하지 않음');
  const left = care.rows.filter(r => r[4] === null).length;
  fs.writeFileSync(path.join(DATA, 'around.json'), `{"updated":"${kst()}","schoolAsOf":"${schools.asOf}","careAsOf":"${care.asOf}","careLeft":${left},"site":{\n${Object.entries(site).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}}\n`);
}
main().catch(e => { console.error('중단:', e.message); process.exit(1); });
