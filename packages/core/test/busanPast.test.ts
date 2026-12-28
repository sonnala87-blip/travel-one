import { describe, expect, it } from 'vitest';
import { createBusanPastLedger } from '../src/fixtures';

describe('다녀온 여행 예시 (부산)', () => {
  it('사용 내역이 다 들어간다', () => {
    const l = createBusanPastLedger({ now: () => '2026-12-17T12:00:00+09:00' });
    const list = l.list({});

    expect(list.length).toBeGreaterThanOrEqual(14);
    expect(list.some((t) => t.lineItems?.length)).toBe(true);
  });
});
