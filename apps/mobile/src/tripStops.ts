/**
 * 여행 일정 항목 → 상세 보기용 장소(좌표·주소·메뉴·오는 길).
 * 여행 계획하기로 만든 여행은 그때 코스의 장소를 쓰고, 아니면 이 도시 예시 장소에서 이름으로 찾고, 그래도 없으면 도시 중심으로 둔다.
 */
import { HOURS_UNKNOWN, cityInfoFor, placeNameOf, placesFor, type CourseStop, type Place } from '@travel-one/core';
import type { TripPlaces } from './memories';
import type { PlaceDetailTarget } from './ui/PlaceDetail';

export interface PlanItem {
  day: number;
  title: string;
  category: string;
  time?: string;
  place?: string;
  transport?: string;
  estimatedCost: number;
}

const CAT_EMOJI: Record<string, string> = { 식비: '🍽️', 관광: '📍', 쇼핑: '🛍️', 교통: '🚆', 숙박: '🏨' };

function fromPlace(p: Place, item: PlanItem): CourseStop {
  return {
    placeId: p.id,
    name: p.name,
    kind: p.kind,
    emoji: p.emoji,
    area: p.area,
    start: item.time ?? '',
    end: item.time ?? '',
    cost: item.estimatedCost,
    ...(p.note ? { note: p.note } : {}),
    ...(p.tip ? { tip: p.tip } : {}),
    ...(p.hours ? { hours: p.hours } : p.hoursGuess ? { hours: HOURS_UNKNOWN } : {}),
    ...(p.rating != null ? { rating: p.rating } : {}),
    lat: p.lat,
    lng: p.lng,
    ...(p.address ? { address: p.address } : {}),
    ...(p.approximateAddress ? { approximateAddress: true } : {}),
    ...(p.phone ? { phone: p.phone } : {}),
    ...(p.website ? { website: p.website } : {}),
    ...(p.menu ? { menu: p.menu } : {}),
  };
}

/** 예시 여행에만 나오고 장소 목록에는 없는 곳. */
const SAMPLE_SPOTS: Record<string, { lat: number; lng: number }> = { '츠키지 장외시장': { lat: 35.66551, lng: 139.77073 } };

const norm = (x: string) => x.replace(/\s|\([^)]*\)|·/g, '');
/** 직접 넣은 일정을 이 도시 장소와 잇는다: 이름이 같은 곳 → 장소 칸이 같은 곳 → 이름이 들어 있는 곳 (세 글자부터). */
function matchPlace(places: Place[], item: PlanItem, name: string, city: string): Place | undefined {
  const exact = places.find((x) => x.name === name) ?? (item.place ? places.find((x) => x.name === item.place) : undefined);
  if (exact || item.category === '교통' || item.category === '숙박' || item.transport === '항공') return exact;
  const title = norm(name);
  // 장소 칸에 도시 이름만 적혀 있으면 어디인지 모르는 것이다 ('오사카'를 오사카성으로 잇지 않는다)
  const spot = item.place && norm(item.place) !== norm(city) ? norm(item.place) : '';
  return places.find((x) => {
    const n = norm(x.name);
    return n.length >= 3 && (title.includes(n) || (spot.length >= 3 && (spot.includes(n) || n.startsWith(spot))));
  });
}

/** 그날 묵는 숙소: 그날까지 체크인한 것 중 마지막, 없으면 첫 숙소. */
function lodgingFor(items: PlanItem[], day: number): PlanItem | undefined {
  const all = items.filter((i) => i.category === '숙박');
  return all.filter((i) => i.day <= day).sort((a, b) => b.day - a.day)[0] ?? all[0];
}

/** 하루치 항목마다 상세 보기 대상. guess: 위치를 몰라 도시 가운데로 둔 곳. */
export function detailTargets(items: PlanItem[], day: number, opts: { country?: string; city?: string; snap?: TripPlaces }): Array<PlaceDetailTarget & { flight: boolean; guess: boolean }> {
  const country = opts.snap?.country ?? opts.country ?? '';
  const city = opts.snap?.city ?? opts.city ?? '';
  const info = cityInfoFor(country, city);
  const center = info.center;
  const places = city ? placesFor(country, city) : [];
  const hotelName = opts.snap?.hotel.name ?? lodgingFor(items, day)?.title.replace(/\s*체크인.*$/, '') ?? '숙소';
  const hotel = { name: hotelName, emoji: '🏨', lat: opts.snap?.hotel.lat ?? center.lat, lng: opts.snap?.hotel.lng ?? center.lng };
  const list = items.filter((i) => i.day === day);
  const stops: CourseStop[] = list.map((item) => {
    const name = placeNameOf(item.title);
    const meal = /^점심/.test(item.title) ? 'lunch' : /^저녁/.test(item.title) ? 'dinner' : /^간식/.test(item.title) ? 'snack' : undefined;
    const snap = opts.snap?.stops.find((x) => x.day === day && x.name === name);
    if (snap) return { ...snap, start: item.time ?? snap.start, cost: item.estimatedCost };
    const p = matchPlace(places, item, name, city);
    if (p) return { ...fromPlace(p, item), name: p.name === name ? p.name : item.title, ...(meal ? { meal } : {}) };
    const spot = item.place ? SAMPLE_SPOTS[item.place] : undefined;
    const isHotel = item.category === '숙박';
    const isFlight = item.transport === '항공';
    return {
      name: item.title,
      kind: isHotel ? 'hotel' : 'sight',
      emoji: isFlight ? '✈️' : (CAT_EMOJI[item.category] ?? '📍'),
      area: item.place ?? city,
      start: item.time ?? '',
      end: item.time ?? '',
      cost: item.estimatedCost,
      note: [item.category, item.transport].filter(Boolean).join(' · '),
      lat: spot?.lat ?? (isHotel ? hotel.lat : center.lat),
      lng: spot?.lng ?? (isHotel ? hotel.lng : center.lng),
      address: isFlight ? info.airportName : `${city} ${item.place ?? ''}`.trim(),
      approximateAddress: true,
    };
  });
  const guess = stops.map((x) => x.lat === center.lat && x.lng === center.lng);
  const pts = stops.map((x, i) => ({ lat: x.lat, lng: x.lng, name: x.name, emoji: x.emoji, ...(guess[i] ? { query: `${list[i].place ?? x.name} ${city}`.trim() } : {}) }));
  const hotelGuess = hotel.lat === center.lat && hotel.lng === center.lng;
  // 항공편은 길 안내 출발점이 될 수 없다: 그 앞의 장소, 없으면 숙소에서 출발
  const isFlight = (i: number) => list[i]?.transport === '항공';
  const fromOf = (i: number) => {
    for (let k = i - 1; k >= 0; k--) if (!isFlight(k)) return pts[k];
    return hotelGuess ? { ...hotel, query: /숙소$/.test(hotelName) ? city : `${hotelName} ${city}`.trim() } : hotel;
  };
  return stops.map((st, i) => ({
    stop: st,
    from: fromOf(i),
    next: pts.find((_, k) => k > i && !isFlight(k)) ?? hotel,
    route: pts,
    hotel,
    label: `${day + 1}일차 ${i + 1}번째`,
    city,
    info,
    flight: isFlight(i),
    guess: guess[i],
  }));
}
