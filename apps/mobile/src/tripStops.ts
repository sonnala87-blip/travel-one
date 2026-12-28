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

/** 하루치 항목마다 상세 보기 대상. */
export function detailTargets(items: PlanItem[], day: number, opts: { country?: string; city?: string; snap?: TripPlaces }): Array<PlaceDetailTarget & { flight: boolean }> {
  const country = opts.snap?.country ?? opts.country ?? '';
  const city = opts.snap?.city ?? opts.city ?? '';
  const info = cityInfoFor(country, city);
  const center = info.center;
  const places = city ? placesFor(country, city) : [];
  const hotelName = opts.snap?.hotel.name ?? items.find((i) => i.category === '숙박')?.title.replace(/\s*체크인.*$/, '') ?? '숙소';
  const hotel = { name: hotelName, emoji: '🏨', lat: opts.snap?.hotel.lat ?? center.lat, lng: opts.snap?.hotel.lng ?? center.lng };
  const list = items.filter((i) => i.day === day);
  const stops: CourseStop[] = list.map((item) => {
    const name = placeNameOf(item.title);
    const meal = /^점심/.test(item.title) ? 'lunch' : /^저녁/.test(item.title) ? 'dinner' : /^간식/.test(item.title) ? 'snack' : undefined;
    const snap = opts.snap?.stops.find((x) => x.day === day && x.name === name);
    if (snap) return { ...snap, start: item.time ?? snap.start, cost: item.estimatedCost };
    const p = places.find((x) => x.name === name);
    if (p) return { ...fromPlace(p, item), ...(meal ? { meal } : {}) };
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
      lat: isHotel ? hotel.lat : center.lat,
      lng: isHotel ? hotel.lng : center.lng,
      address: isFlight ? info.airportName : `${city} ${item.place ?? ''}`.trim(),
      approximateAddress: true,
    };
  });
  const pts = stops.map((x) => ({ lat: x.lat, lng: x.lng, name: x.name, emoji: x.emoji }));
  // 항공편은 길 안내 출발점이 될 수 없다: 그 앞의 장소, 없으면 숙소에서 출발
  const isFlight = (i: number) => list[i]?.transport === '항공';
  const fromOf = (i: number) => {
    for (let k = i - 1; k >= 0; k--) if (!isFlight(k)) return pts[k];
    return hotel;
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
  }));
}
