/**
 * 조사한 지역 데이터(JSON) → packages/core/src/regions/*.ts
 *
 *   node packages/core/scripts/import-places.mjs <JSON 폴더> [KR-제주,KR-부산,…]
 *
 * 뒤에 적은 지역만 넣는다 (안 적으면 전부). 조사가 끝났다고 확인된 지역만 앱에 넣기 위해서다.
 *
 * JSON은 지역마다 하나 (예: KR-제주.json). 앱에 필요한 필드만 옮기고, 글로 적힌 휴무·매표 마감·쉬는 시간을 숫자로 바꾼다.
 * 좌표를 확인하지 못한 장소는 unplaced로 따로 둔다 (코스에는 넣지 않고 목록에만 보여 준다).
 */
import { fixOf, looksSeasonal, missingSeasonal, needsOvernight, seasonalOf } from './seasonal.mjs';
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2];
if (!dir) throw new Error('JSON 폴더를 적어 주세요');
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../src/regions');
const NTH = { 첫째: 1, 둘째: 2, 셋째: 3, 넷째: 4, 마지막: -1 };
const WD = '일월화수목금토';
const https = (u) => (/^https?:\/\//.test(u ?? '') ? u : undefined);

/** '3·6·9' → [3,6,9], '11~3' → [11,12,1,2,3]. */
function monthList(t) {
  return t.split(/[·,]/).flatMap((x) => {
    const [a, b = a] = x.split('~').map((v) => Number(v.trim()));
    const out = [];
    for (let m = a; ; m = (m % 12) + 1) {
      out.push(m);
      if (m === b || out.length >= 12) return out;
    }
  });
}

/** 팁에 적힌 '휴무 매월 첫째 월요일', '매표 마감 17:00', '쉬는 시간 15:00~17:00'. */
function rules(tip = '') {
  const r = {};
  // '휴무 첫째·셋째 일요일', '휴무 매월 첫째 월요일', '휴무 3·6월 첫째 월요일', '휴무 마지막 월요일', '11~3월은 월요일 휴무'
  const nth = [];
  for (const m of tip.matchAll(/(?:휴무\s*|매월\s*)(?:매월\s*)?(?:([\d·,~\s]+)월\s*)?((?:(?:첫째|둘째|셋째|넷째|마지막)[\s·,]*)+)([일월화수목금토])요일/g))
    for (const n of m[2].matchAll(/첫째|둘째|셋째|넷째|마지막/g)) nth.push([NTH[n[0]], WD.indexOf(m[3]), ...(m[1] ? [monthList(m[1])] : [])]);
  for (const m of tip.matchAll(/([\d·,~]+)월[은에는]*\s*([일월화수목금토])요일\s*휴무/g)) nth.push([0, WD.indexOf(m[2]), monthList(m[1])]);
  if (nth.length) r.closedNth = nth;
  const md = '(\\d{1,2})월\\s*(\\d{1,2})일';
  const off = new RegExp(`휴무[^·]*?${md}(?:\\s*~\\s*${md})?`).exec(tip);
  if (off) {
    const f = (m, d) => `${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    r.closedDates = [[f(off[1], off[2]), off[3] ? f(off[3], off[4]) : f(off[1], off[2])]];
  }
  // '매월 18일 휴무'
  const monthly = /매월\s*(\d{1,2})일\s*휴무/.exec(tip);
  if (monthly) r.closedDates = [...(r.closedDates ?? []), ...Array.from({ length: 12 }, (_, i) => { const d = `${String(i + 1).padStart(2, '0')}-${monthly[1].padStart(2, '0')}`; return [d, d]; })];
  const last = /(?:매표|입장|주문|발권)\s*마감\s*(\d{1,2}:\d{2})/.exec(tip);
  if (last) r.lastEntry = last[1].padStart(5, '0');
  const brk = /쉬는 시간\s*(\d{1,2}:\d{2}\s*~\s*\d{1,2}:\d{2})/.exec(tip);
  if (brk) r.breakTime = brk[1].replace(/\s/g, '');
  return r;
}

function place(p, country, city) {
  const seasonal = seasonalOf(country, city, p);
  if (!seasonal && looksSeasonal(p)) console.log(`  계절 확인 필요: ${city} ${p.name} (${[p.note, p.tip].filter(Boolean).join(' · ')})`);
  return clean({
    id: p.id, name: p.name, kind: p.kind, area: p.area ?? '', lat: p.lat, lng: p.lng,
    durationMin: p.durationMin, cost: p.cost ?? 0, costUnknown: p.cost == null || undefined,
    popularity: p.popularity, emoji: p.emoji, hours: p.hours, hoursGuess: p.hours ? undefined : p.suggestedWindow, note: p.note, tip: p.tip,
    address: p.address, approximateAddress: p.approximateAddress || p.positionSource?.includes('대략') || (!p.address && p.lat != null) || undefined,
    phone: p.phone, website: https(p.website), indoor: p.indoor,
    closedWeekdays: p.closedWeekdays?.length ? p.closedWeekdays : undefined,
    months: p.months?.length ? p.months : undefined, seasonal, source: https(p.source), ...rules(p.tip), ...(p.lastEntry ? { lastEntry: p.lastEntry } : {}), ...fixOf(city, p),
  });
}
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
/** 지도에 숙소로 올라 있지만 여행객이 바로 묵기 어려운 곳 (공무원 시설, 사진관, 야영장, 대실 숙소, 공원·회사 이름). */
const NOT_HOTEL = /연수원|수련원|휴양소|인생네컷|캠핑|야영|love h[oô]tel|national park$|delaware north/i;
const placed = (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng);

const only = process.argv[3]?.split(',').map((x) => x.normalize('NFC'));
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && (!only || only.includes(f.normalize('NFC').replace(/\.json$/, '')))).sort();
if (only && files.length !== only.length) throw new Error('없는 지역이 있어요');
// 예전에 만든 파일을 치우고 다시 만든다
for (const f of readdirSync(out)) if (f.endsWith('.ts')) unlinkSync(join(out, f));
const names = [];
for (const f of files) {
  const d = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const region = clean({
    country: d.country,
    city: d.city,
    checkedAt: d.checkedAt,
    center: d.center,
    places: d.places.filter((p) => placed(p) && !needsOvernight(p)).map((p) => place(p, d.country, d.city)),
    unplaced: d.places.filter((p) => !placed(p)).map((p) => clean({ name: p.name, kind: p.kind, emoji: p.emoji, area: p.area, hours: p.hours, cost: p.cost, note: p.note, tip: p.tip, source: https(p.source) })),
    hotels: (d.hotels ?? []).filter((h) => placed(h) && !NOT_HOTEL.test(h.name)).map((h) => clean({ name: h.name, area: h.area ?? '', lat: h.lat, lng: h.lng, stars: h.stars, priceFrom: h.priceFrom, priceBasis: h.priceBasis, listedOnly: h.listing === 'map' || undefined, phone: h.phone, website: https(h.website), source: https(h.source) })),
    gifts: (d.gifts ?? []).map((g) => clean({ name: g.name, area: g.area, where: g.where, price: g.price, hours: g.hours, note: g.note, address: g.address, source: https(g.source) })),
    climate: d.climate?.length === 12 ? d.climate.map((c) => clean({ avg: c.avg, high: c.high, low: c.low, rainDays: c.rainDays, snowDays: c.snowDays })) : undefined,
    season: d.season?.length === 12 ? d.season : undefined,
    seasonNotes: (d.seasonNotes ?? []).map((n) => clean({ kind: n.kind, months: n.months, note: n.note, source: https(n.source) })),
    festivals: (d.festivals ?? []).map((x) => clean({ name: x.name, start: x.start, end: x.end, when: x.when, place: x.place, lat: x.lat, lng: x.lng, confirmed: !!x.confirmed, basis: x.basis, source: https(x.source) })),
  });
  const base = f.replace(/\.json$/, '');
  const id = `${d.country.toLowerCase()}_${Buffer.from(d.city).toString('hex').slice(0, 24)}`.replace(/[^a-z0-9_]/g, '_');
  writeFileSync(join(out, `${id}.ts`), `// ${base}: import-places.mjs가 만든 파일. 직접 고치지 말고 조사 데이터를 고친 뒤 다시 만든다.\nimport type { RegionData } from '../regionData.js';\n\nexport const region: RegionData = ${JSON.stringify(region, null, 1)};\n`);
  names.push([id, base]);
  console.log(base, `명소·맛집 ${region.places.length}곳, 위치 확인 전 ${region.unplaced.length}곳, 호텔 ${region.hotels.length}곳`);
}
writeFileSync(join(out, 'index.ts'), `// import-places.mjs가 만든 파일.\nimport type { RegionData } from '../regionData.js';\n${names.map(([id], i) => `import { region as r${i} } from './${id}.js';`).join('\n')}\n\nexport const REGIONS: RegionData[] = [${names.map((_, i) => `r${i}`).join(', ')}];\n`);
const cities = files.map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')).city);
const missing = missingSeasonal(cities);
if (missing.length) console.warn(`seasonal.mjs에 있지만 데이터에 없는 곳: ${missing.join(', ')}`);
