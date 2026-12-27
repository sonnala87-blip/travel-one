import { describe, expect, it } from 'vitest';
import { TripLedger, affectedBookings, createBusanPastLedger, diffItinerary } from '../src/index';

const make = () => createBusanPastLedger({ now: () => '2026-12-17T12:00:00+09:00' });

describe('확정한 일정 수정', () => {
  it('고치지 않았으면 바뀐 내용이 없다', () => {
    const l = make();
    const snap = l.itinerarySnapshot();
    const d = diffItinerary(snap, l.itinerarySnapshot());
    expect(d.changes).toEqual([]);
    expect(d.dates).toBeUndefined();
    expect(d.costBefore).toBe(d.costAfter);
  });

  it('비용·시각·추가·삭제와 날짜 변경을 찾는다', () => {
    const l = make();
    const a = l.addItineraryItem({ day: 0, title: '전망대', category: '관광', estimatedCost: 10_000, time: '10:00' });
    const b = l.addItineraryItem({ day: 1, title: '시장', category: '관광', estimatedCost: 5_000 });
    const snap = l.itinerarySnapshot();
    l.updateItineraryItem(a.id, { estimatedCost: 15_000, time: '11:00' });
    l.removeItineraryItem(b.id);
    l.addItineraryItem({ day: 1, title: '새 카페', category: '식비', estimatedCost: 7_000 });
    const d = diffItinerary(snap, l.itinerarySnapshot());
    expect(d.changes.find((c) => c.title === '전망대')?.kinds).toEqual(['time', 'cost']);
    expect(d.changes.find((c) => c.title === '시장')?.kinds).toEqual(['removed']);
    expect(d.changes.find((c) => c.title === '새 카페')?.kinds).toEqual(['added']);
    expect(d.costAfter - d.costBefore).toBe(7_000);
    expect(affectedBookings(d, snap, [a.id]).map((x) => x.title)).toEqual(['전망대']);

    l.updateTrip({ startDate: '2026-12-20' });
    expect(diffItinerary(snap, l.itinerarySnapshot()).dates).toBeDefined();
  });

  it('다시 짠 코스에 같은 곳이 있으면 뺐다 넣은 것으로 보지 않는다', () => {
    const l = make();
    const a = l.addItineraryItem({ day: 0, title: '전망대', category: '관광', estimatedCost: 10_000, time: '10:00' });
    const snap = l.itinerarySnapshot();
    l.removeItineraryItem(a.id);
    l.addItineraryItem({ day: 1, title: '전망대', category: '관광', estimatedCost: 10_000, time: '10:00' });
    const c = diffItinerary(snap, l.itinerarySnapshot()).changes;
    expect(c).toHaveLength(1);
    expect(c[0].kinds).toEqual(['moved']);
  });

  it('지운 일정의 번호를 새 일정이 물려받지 않는다 (저장했다 불러와도)', () => {
    const l = make();
    const a = l.addItineraryItem({ day: 0, title: '예약한 투어', category: '관광', estimatedCost: 10_000 });
    l.removeItineraryItem(a.id);
    const again = TripLedger.fromState(JSON.parse(JSON.stringify(l.exportState())), { fx: l.fx });
    expect(again.addItineraryItem({ day: 0, title: '다른 곳', category: '관광', estimatedCost: 0 }).id).not.toBe(a.id);
  });

  it('되돌리면 일정·날짜·결제 연결이 처음과 같고 결제 기록은 그대로다', () => {
    const l = make();
    const linked = l.list({}).find((t) => t.linkedItineraryId);
    const snap = l.itinerarySnapshot();
    const spent = l.list({}).length;
    for (const i of [...l.itinerary]) l.removeItineraryItem(i.id);
    l.updateTrip({ startDate: '2027-02-01' });
    // 저장했다 다시 켠 것과 같게 JSON을 거친다
    l.restoreItinerary(JSON.parse(JSON.stringify(snap)));
    expect(l.itinerarySnapshot()).toEqual(snap);
    expect(l.list({}).length).toBe(spent);
    if (linked) expect(l.list({}).find((t) => t.transactionId === linked.transactionId)?.linkedItineraryId).toBe(linked.linkedItineraryId);
  });
});
