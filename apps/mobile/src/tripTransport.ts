/**
 * 이 여행에 어떤 교통편 예약이 필요한지 (일정 확정 버튼·단계별 예약 첫 단계에 씀).
 * - flight: 일정에 항공편이 있거나, 해외 여행인데 아직 교통편을 안 고름
 * - ground: 국내 기차·버스·자차를 고름 → '교통편'
 * - none: 국내 여행에서 도보·필요 없음을 고름 → 교통편 단계 없이 숙소부터 (Son 2026-12-17)
 */
import { isDomesticGround } from '@travel-one/core';

export const GROUND = /SRT|KTX|새마을|ITX|무궁화|고속버스|자차|^배$/;
export type TransportKind = 'flight' | 'ground' | 'none';

interface ItemLike {
  category: string;
  transport?: string;
}
interface TripLike {
  stops?: Array<{ country?: string; city?: string }>;
}

export function transportKind(trip: TripLike, items: ItemLike[]): TransportKind {
  if (items.some((i) => i.transport === '항공')) return 'flight';
  if (items.some((i) => i.category === '교통' && GROUND.test(i.transport ?? ''))) return 'ground';
  const stops = trip.stops ?? [];
  if (stops.length && stops.every((s) => isDomesticGround({ country: s.country ?? '', city: s.city ?? '' }))) return 'none';
  return 'flight';
}
