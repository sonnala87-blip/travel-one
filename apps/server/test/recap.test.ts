/** 여행 돌아보기·내 계획 설정 저장과 익명 통계. */
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { JST } from '@travel-one/core';
import { buildApp } from '../src/app.js';
import { MemoryStore, type Store } from '../src/store.js';
import { PostgresStore, fromPglite } from '../src/pgStore.js';

const SECRET = 'test-secret-test-secret-test-secret-0123';
let keyN = 0;

function client(app: ReturnType<typeof buildApp>, token: string) {
  return async (method: 'GET' | 'PUT', url: string, payload?: unknown) => {
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    if (method !== 'GET') headers['idempotency-key'] = `r${++keyN}`;
    const res = await app.inject({ method, url: `/api/v1${url}`, payload: payload as never, headers });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
}

describe.each([
  ['메모리', async () => new MemoryStore() as Store],
  ['PostgreSQL', async () => new PostgresStore(fromPglite(new PGlite() as never)) as Store],
])('여행 돌아보기 (%s)', (_n, mk) => {
  it('내 돌아보기를 저장·다시 읽고, 사진은 받지 않으며, 통계는 익명 동의한 것만', async () => {
    const store = await mk();
    await store.init();
    const app = buildApp({ store, now: () => JST('2026-11-26T10:00'), authSecret: SECRET });
    const a = client(app, 'dev-alice');
    const b = client(app, 'dev-bob');

    expect((await a('GET', '/trips/t1/recap')).status).toBe(404);
    const put = await a('PUT', '/trips/t1/recap', {
      completed: true,
      mood: 4,
      items: [{ itemId: '0-0-오타루 운하', result: 'skipped', reasons: ['날씨'] }],
      shareAnonymous: true,
      anon: [{ category: '관광', result: 'skipped', reasons: ['날씨'] }, { category: '식비', result: 'done', reasons: [] }],
      note: '좋았어요',
      photos: ['a.jpg'],
    });
    expect(put.status).toBe(200);
    const got = await a('GET', '/trips/t1/recap');
    expect(got.body).toMatchObject({ tripId: 't1', mood: 4, note: '좋았어요' });
    expect(got.body.photos).toBeUndefined();
    // 다른 사람은 내 돌아보기를 못 본다
    expect((await b('GET', '/trips/t1/recap')).status).toBe(404);
    // 동의 안 한 돌아보기는 통계에 안 들어간다
    await b('PUT', '/trips/t2/recap', { shareAnonymous: false, anon: [{ category: '관광', result: 'done', reasons: [] }] });

    const stats = (await b('GET', '/stats/recap')).body;
    expect(stats.recaps).toBe(1);
    const sight = stats.categories.find((c: { category: string }) => c.category === '관광');
    expect(sight).toMatchObject({ items: 1, skippedRate: 1, topReasons: [{ reason: '날씨', count: 1 }] });
    expect(JSON.stringify(stats)).not.toContain('좋았어요');
    expect(JSON.stringify(stats)).not.toContain('alice');

    expect((await a('GET', '/me/plan-prefs')).body).toBeNull();
    await a('PUT', '/me/plan-prefs', { pace: -1, startTime: '10:30', maxStopsPerDay: 3, travelBuffer: 15, wants: ['출발 늦게'] });
    expect((await a('GET', '/me/plan-prefs')).body).toMatchObject({ pace: -1, maxStopsPerDay: 3 });
    expect((await a('PUT', '/trips/t1/recap', [1, 2])).status).toBe(400);
  });
});
