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
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2];
if (!dir) throw new Error('JSON 폴더를 적어 주세요');
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../src/regions');
const NTH = { 첫째: 1, 둘째: 2, 셋째: 3, 넷째: 4 };
const WD = '일월화수목금토';
const https = (u) => (/^https?:\/\//.test(u ?? '') ? u : undefined);

/** 팁에 적힌 '휴무 매월 첫째 월요일', '매표 마감 17:00', '쉬는 시간 15:00~17:00'. */
function rules(tip = '') {
  const r = {};
  const nth = [...tip.matchAll(/매월\s*((?:(?:첫째|둘째|셋째|넷째)[\s·,]*)+)\s*([일월화수목금토])요일/g)].flatMap((m) => [...m[1].matchAll(/첫째|둘째|셋째|넷째/g)].map((n) => [NTH[n[0]], WD.indexOf(m[2])]));
  if (nth.length) r.closedNth = nth;
  const md = '(\\d{1,2})월\\s*(\\d{1,2})일';
  const off = new RegExp(`휴무[^·]*?${md}(?:\\s*~\\s*${md})?`).exec(tip);
  if (off) {
    const f = (m, d) => `${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    r.closedDates = [[f(off[1], off[2]), off[3] ? f(off[3], off[4]) : f(off[1], off[2])]];
  }
  const last = /(?:매표|입장|주문|발권)\s*마감\s*(\d{1,2}:\d{2})/.exec(tip);
  if (last) r.lastEntry = last[1].padStart(5, '0');
  const brk = /쉬는 시간\s*(\d{1,2}:\d{2}\s*~\s*\d{1,2}:\d{2})/.exec(tip);
  if (brk) r.breakTime = brk[1].replace(/\s/g, '');
  return r;
}

function place(p) {
  return clean({
    id: p.id, name: p.name, kind: p.kind, area: p.area ?? '', lat: p.lat, lng: p.lng,
    durationMin: p.durationMin, cost: p.cost ?? 0, costUnknown: p.cost == null || undefined,
    popularity: p.popularity, emoji: p.emoji, hours: p.hours, note: p.note, tip: p.tip,
    address: p.address, approximateAddress: p.approximateAddress || (!p.address && p.lat != null) || undefined,
    phone: p.phone, website: https(p.website), indoor: p.indoor,
    closedWeekdays: p.closedWeekdays?.length ? p.closedWeekdays : undefined,
    months: p.months?.length ? p.months : undefined, source: https(p.source), ...rules(p.tip),
  });
}
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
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
    places: d.places.filter(placed).map(place),
    unplaced: d.places.filter((p) => !placed(p)).map((p) => clean({ name: p.name, kind: p.kind, emoji: p.emoji, area: p.area, hours: p.hours, cost: p.cost, note: p.note, tip: p.tip, source: https(p.source) })),
    hotels: (d.hotels ?? []).filter(placed).map((h) => clean({ name: h.name, area: h.area ?? '', lat: h.lat, lng: h.lng, stars: h.stars, priceFrom: h.priceFrom, priceBasis: h.priceBasis, listedOnly: h.listing === 'map' || undefined, phone: h.phone, website: https(h.website), source: https(h.source) })),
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
