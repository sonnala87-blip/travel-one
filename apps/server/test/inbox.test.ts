/**
 * 예약 메일 전달 주소: 주소 만들기 → 메일 수신 웹훅 → 받은편지함 → 앱이 추가하고 지우기.
 * 메일 본문은 저장하지 않고, 받은 예약은 사용자가 확인해야 원장에 들어간다.
 */
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { JST } from '@travel-one/core';
import { buildApp, type AppOptions } from '../src/app.js';
import { MemoryStore, type Store } from '../src/store.js';
import { PostgresStore, fromPglite } from '../src/pgStore.js';

const SECRET = 'test-secret-test-secret-test-secret-0123';
const HOOK = 'hook-secret-0123456789';
let keyN = 0;

const make = (store: Store, extra: AppOptions = {}) => buildApp({ store, now: () => JST('2026-11-20T10:00'), authSecret: SECRET, inboundSecret: HOOK, inboundDomain: 'in.example.com', ...extra });

function client(app: ReturnType<typeof buildApp>, token: string) {
  return async (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown) => {
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    if (method !== 'GET') headers['idempotency-key'] = `i${++keyN}`;
    const res = await app.inject({ method, url: `/api/v1${url}`, payload: payload as never, headers });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
}

const hook = (app: ReturnType<typeof buildApp>, payload: unknown, secret = HOOK) => app.inject({ method: 'POST', url: '/api/v1/inbound/email', payload: payload as never, headers: { 'x-inbound-secret': secret } });

const MAIL = {
  from: 'Son <me@gmail.com>',
  subject: 'Fwd: [아고다] 예약 확정 - 신주쿠 그랜드 호텔',
  text: '---------- Forwarded message ---------\nFrom: Agoda <no-reply@agoda-emails.com>\n\n홍길동 고객님\n예약 번호: 1234567890\n체크인: 2026년 12월 10일\n체크아웃: 2026년 12월 14일\n총 결제 금액 KRW 612,400\n연락처 010-1234-5678',
};

describe.each([
  ['메모리', async () => new MemoryStore() as Store],
  ['PostgreSQL', async () => new PostgresStore(fromPglite(new PGlite() as never)) as Store],
])('예약 메일 받은편지함 (%s)', (_n, mk) => {
  it('주소 → 메일 수신 → 받은 예약 목록 → 지우기. 재시작해도 남고, 본문은 저장하지 않는다', async () => {
    const store = await mk();
    const app = make(store);
    const me = client(app, 'dev-me');
    expect((await me('GET', '/me/inbox')).body).toMatchObject({ enabled: true, address: null, items: [] });
    const { address } = (await me('POST', '/me/inbox/address')).body;
    expect(address).toMatch(/^t-[a-z0-9]{20}@in\.example\.com$/);

    const r = await hook(app, { ...MAIL, to: [`"Travel One" <${address}>`] });
    expect(r.statusCode).toBe(202);
    expect(r.json()).toEqual({ accepted: true });

    const app2 = make(store); // 재시작
    const me2 = client(app2, 'dev-me');
    const inbox = (await me2('GET', '/me/inbox')).body;
    expect(inbox.address).toBe(address);
    expect(inbox.items).toHaveLength(1);
    expect(inbox.items[0].booking).toMatchObject({ providerId: 'agoda', status: 'confirmed', bookingRef: '1234567890', amount: 612_400, startDate: '2026-12-10', endDate: '2026-12-14' });
    const dump = JSON.stringify(inbox);
    expect(dump).not.toContain('홍길동');
    expect(dump).not.toContain('010-1234');
    expect(dump).not.toContain('Forwarded');

    expect((await me2('DELETE', `/me/inbox/${inbox.items[0].id}`)).status).toBe(204);
    expect((await me2('GET', '/me/inbox')).body.items).toEqual([]);
    expect((await me2('DELETE', `/me/inbox/${inbox.items[0].id}`)).status).toBe(404);
  });

  it('비밀값이 틀리면 401, 없는 주소·예약 아닌 메일은 202로 받고 버린다, 주소를 바꾸면 이전 주소는 안 받는다', async () => {
    const store = await mk();
    const app = make(store);
    const me = client(app, 'dev-me');
    const other = client(app, 'dev-friend');
    const old = (await me('POST', '/me/inbox/address')).body.address;
    expect((await hook(app, { ...MAIL, to: old }, 'wrong')).statusCode).toBe(401);
    expect((await hook(app, { ...MAIL, to: 't-aaaaaaaaaaaaaaaaaaaa@in.example.com' })).json()).toEqual({ accepted: false });
    expect((await hook(app, { to: old, from: 'promo@agoda.com', subject: '(광고) 도쿄 호텔 특가 알림', text: '할인' })).json()).toEqual({ accepted: false });
    const fresh = (await me('POST', '/me/inbox/address')).body.address;
    expect(fresh).not.toBe(old);
    expect((await hook(app, { ...MAIL, to: old })).json()).toEqual({ accepted: false });
    expect((await hook(app, { ...MAIL, to: fresh })).json()).toEqual({ accepted: true });
    // 다른 사람 받은편지함에는 안 보이고, 다른 사람이 지울 수도 없다
    expect((await other('GET', '/me/inbox')).body.items).toEqual([]);
    const id = (await me('GET', '/me/inbox')).body.items[0].id;
    expect((await other('DELETE', `/me/inbox/${id}`)).status).toBe(404);
    // 주소 끄기
    expect((await me('DELETE', '/me/inbox/address')).status).toBe(204);
    expect((await hook(app, { ...MAIL, to: fresh })).json()).toEqual({ accepted: false });
  });
});

describe('Gmail 자동 전달 확인', () => {
  it('Gmail 확인 메일은 코드만 꺼내 보여 준다', async () => {
    const app = make(new MemoryStore());
    const me = client(app, 'dev-me');
    const { address } = (await me('POST', '/me/inbox/address')).body;
    const r = await hook(app, { to: address, from: 'Gmail Team <forwarding-noreply@google.com>', subject: '(#123456789) Gmail 전달 확인 - me@gmail.com에서 메일 수신', text: '확인 코드: 123456789\n아래 링크를 클릭하여 요청을 확인하세요 https://mail.google.com/...' });
    expect(r.json()).toEqual({ accepted: true });
    const items = (await me('GET', '/me/inbox')).body.items;
    expect(items).toHaveLength(1);
    expect(items[0].forwardingCode).toBe('123456789');
    expect(items[0].booking).toBeUndefined();
    expect(JSON.stringify(items)).not.toContain('mail.google.com');
  });
});

describe('메일 받기 설정', () => {
  it('비밀값이 없으면 웹훅 입구가 닫혀 있다 (404)', async () => {
    const app = make(new MemoryStore(), { inboundSecret: '' });
    const prev = process.env.INBOUND_EMAIL_SECRET;
    delete process.env.INBOUND_EMAIL_SECRET;
    try {
      expect((await hook(app, { ...MAIL, to: 'x' }, '')).statusCode).toBe(404);
    } finally {
      if (prev != null) process.env.INBOUND_EMAIL_SECRET = prev;
    }
  });

  it('예약 메일 수집 권한을 끄면 받은 메일을 읽지 않는다', async () => {
    const app = make(new MemoryStore());
    const me = client(app, 'dev-me');
    const { address } = (await me('POST', '/me/inbox/address')).body;
    const put = await app.inject({ method: 'PUT', url: '/api/v1/me/consents', payload: { consents: { email: false } }, headers: { authorization: 'Bearer dev-me', 'idempotency-key': 'c1' } });
    expect(put.statusCode).toBe(200);
    expect((await hook(app, { ...MAIL, to: address })).json()).toEqual({ accepted: false });
  });
});
