/** 일정 순서 바꾸기·영업시간·밤늦은 일정. */
import { describe, expect, it } from 'vitest';
import { isClosedAt, isLateAt, isNowSlot, moveInList, parseHours, retimeDay } from '../src/index.js';

const info = { transitFare: 2000 };

describe('retimeDay', () => {
  it('keeps the earliest start and adds stay plus travel', () => {
    const a = { id: 'a', time: '10:00', minutes: 60, at: { lat: 35.0, lng: 135.0 } };
    const b = { id: 'b', time: '12:00', minutes: 90, at: { lat: 35.02, lng: 135.0 } };
    const r = retimeDay([b, a], { lat: 35.0, lng: 135.0 }, info);
    expect(r[0]).toMatchObject({ id: 'b', time: '10:00' });
    expect(r[0].transport).toMatch(/분$/);
    const second = Number(r[1].time.slice(0, 2)) * 60 + Number(r[1].time.slice(3));
    expect(second).toBe(10 * 60 + 90 + r[1].travel!.minutes);
  });

  it('caps times at 23:59', () => {
    const r = retimeDay(
      [
        { id: 'a', time: '22:00', minutes: 200, at: { lat: 1, lng: 1 } },
        { id: 'b', time: '23:00', minutes: 60, at: { lat: 1, lng: 1 } },
      ],
      null,
      info,
    );
    expect(r[1].time).toBe('23:59');
  });
});

describe('moveInList', () => {
  it('swaps with the neighbour and ignores moves past the ends', () => {
    expect(moveInList([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
    expect(moveInList([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });
});

describe('opening hours', () => {
  it('parses ranges and treats unknown text as open', () => {
    expect(parseHours('09:00~17:00')).toEqual([540, 1020]);
    expect(parseHours('18:00~02:00')).toEqual([1080, 1560]);
    expect(parseHours('종일')).toBeNull();
    expect(isClosedAt('종일', 23 * 60)).toBe(false);
  });
  it('marks before opening and near closing as closed', () => {
    expect(isClosedAt('09:00~17:00', 8 * 60)).toBe(true);
    expect(isClosedAt('09:00~17:00', 12 * 60)).toBe(false);
    expect(isClosedAt('09:00~17:00', 16 * 60 + 50)).toBe(true);
    expect(isClosedAt('18:00~02:00', 60)).toBe(false);
  });
  it('flags late and now slots', () => {
    expect(isLateAt(22 * 60 + 30)).toBe(true);
    expect(isLateAt(20 * 60)).toBe(false);
    expect(isNowSlot(600, 590, 660)).toBe(true);
    expect(isNowSlot(670, 590, 660)).toBe(false);
  });
});
