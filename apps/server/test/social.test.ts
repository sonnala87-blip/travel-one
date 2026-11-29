/** 소셜 로그인(테스트용 확인기)·비밀번호 재설정: 메모리 저장소와 PostgreSQL(PGlite) 둘 다. */
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { buildApp } from '../src/app.js';
import { DevMailer } from '../src/mailer.js';
import { PostgresStore, fromPglite } from '../src/pgStore.js';
import { mockSocialToken } from '../src/social.js';
import { MemoryStore, type Store } from '../src/store.js';

const SECRET = 'x'.repeat(40);
let clock = Date.parse('2026-11-29T00:00:00Z');
const now = () => new Date(clock).toISOString();

const stores: Array<[string, () => Store]> = [
  ['메모리', () => new MemoryStore()],
  ['PostgreSQL', () => new PostgresStore(fromPglite(new PGlite() as never))],
];

describe.each(stores)('소셜 로그인·비밀번호 재설정 (%s)', (_n, mk) => {
  const setup = () => {
    const store = mk();
    const mailer = new DevMailer();
    const app = buildApp({ store, authSecret: SECRET, now, mailer });
    const post = (url: string, payload: object, token?: string) => app.inject({ method: 'POST', url, payload: payload as never, headers: token ? { authorization: `Bearer ${token}`, 'idempotency-key': `${Math.random()}` } : {} });
    const get = (url: string, token: string) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
    return { app, store, mailer, post, get };
  };

  it('카카오로 처음 로그인하면 가입, 다시 하면 같은 계정, 이메일 계정과는 자동으로 합치지 않는다', async () => {
    const { app, post, get } = setup();
    const kakao = mockSocialToken({ sub: 'k-111', name: '민지' });
    const first = await post('/api/v1/auth/social', { provider: 'kakao', token: kakao });
    expect(first.statusCode).toBe(201);
    expect(first.json().user).toMatchObject({ name: '민지', email: null });
    const again = await post('/api/v1/auth/social', { provider: 'kakao', token: kakao });
    expect(again.statusCode).toBe(200);
    expect(again.json().user.id).toBe(first.json().user.id);
    // 토큰 이상·지원 안 함
    expect((await post('/api/v1/auth/social', { provider: 'kakao', token: 'garbage' })).statusCode).toBe(401);
    expect((await post('/api/v1/auth/social', { provider: 'naver', token: kakao })).json().error).toBe('invalid_provider');

    // 같은 이메일로 이미 가입: 409 link_required → 이메일로 로그인해서 연결
    const son = (await post('/api/v1/auth/signup', { email: 'son@example.com', password: 'password1', name: 'Son' })).json();
    const google = mockSocialToken({ sub: 'g-222', email: 'SON@example.com', emailVerified: true });
    const conflict = await post('/api/v1/auth/social', { provider: 'google', token: google });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error).toBe('link_required');
    // 확인 안 된 이메일은 계정 찾기에 쓰지 않는다 → 새 계정 (이메일 없음)
    const unverified = await post('/api/v1/auth/social', { provider: 'google', token: mockSocialToken({ sub: 'g-999', email: 'son@example.com' }) });
    expect(unverified.statusCode).toBe(201);
    expect(unverified.json().user.email).toBeNull();

    const linked = await post('/api/v1/me/identities', { provider: 'google', token: google }, son.accessToken);
    expect(linked.statusCode).toBe(200);
    expect(linked.json()).toMatchObject({ password: true, email: 'son@example.com', identities: [{ provider: 'google', email: 'son@example.com' }] });
    const viaGoogle = await post('/api/v1/auth/social', { provider: 'google', token: google });
    expect(viaGoogle.json().user.id).toBe(son.user.id);
    // 남의 카카오는 연결 못 함
    expect((await post('/api/v1/me/identities', { provider: 'kakao', token: kakao }, son.accessToken)).json().error).toBe('identity_taken');

    // 민지(카카오만): 마지막 로그인 방법은 못 끊는다
    const minji = first.json().accessToken;
    const del = await app.inject({ method: 'DELETE', url: '/api/v1/me/identities/kakao', headers: { authorization: `Bearer ${minji}`, 'idempotency-key': 'd1' } });
    expect(del.json().error).toBe('last_login_method');
    // Son은 비밀번호가 있으니 끊을 수 있다
    const del2 = await app.inject({ method: 'DELETE', url: '/api/v1/me/identities/google', headers: { authorization: `Bearer ${son.accessToken}`, 'idempotency-key': 'd2' } });
    expect(del2.json().identities).toEqual([]);
    expect((await get('/api/v1/me/login-methods', minji)).json()).toMatchObject({ password: false, identities: [{ provider: 'kakao' }] });
    await app.close();
  });

  it('비밀번호 재설정: 가입 여부를 알리지 않고, 코드는 5번 틀리면 무효, 재설정하면 모든 기기 로그아웃', async () => {
    const { app, mailer, post } = setup();
    const son = (await post('/api/v1/auth/signup', { email: 'son@example.com', password: 'password1', name: 'Son' })).json();
    const nobody = await post('/api/v1/auth/password/forgot', { email: 'nobody@example.com' });
    const forgot = await post('/api/v1/auth/password/forgot', { email: 'Son@example.com' });
    expect([nobody.statusCode, forgot.statusCode]).toEqual([202, 202]);
    expect(nobody.json()).toEqual(forgot.json());
    expect(mailer.sent.map((m) => m.to)).toEqual(['son@example.com']);
    expect((await post('/api/v1/auth/password/forgot', { email: 'son@example.com' })).statusCode).toBe(429);
    const code = mailer.sent[0].text.match(/(\d{6})/)![1];

    const wrong = code === '000000' ? '111111' : '000000';
    expect((await post('/api/v1/auth/password/reset', { email: 'son@example.com', code: wrong, newPassword: 'newpass12' })).json().error).toBe('invalid_code');
    const ok = await post('/api/v1/auth/password/reset', { email: 'son@example.com', code, newPassword: 'newpass12' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.id).toBe(son.user.id);
    // 코드는 한 번만, 예전 세션은 끊김, 새 비밀번호로 로그인
    expect((await post('/api/v1/auth/password/reset', { email: 'son@example.com', code, newPassword: 'again1234' })).statusCode).toBe(400);
    expect((await post('/api/v1/auth/refresh', { refreshToken: son.refreshToken })).statusCode).toBe(401);
    expect((await post('/api/v1/auth/login', { email: 'son@example.com', password: 'password1' })).statusCode).toBe(401);
    expect((await post('/api/v1/auth/login', { email: 'son@example.com', password: 'newpass12' })).statusCode).toBe(200);

    // 5번 틀리면 맞는 코드도 무효
    clock += 2 * 60_000;
    await post('/api/v1/auth/password/forgot', { email: 'son@example.com' });
    const code2 = mailer.sent.at(-1)!.text.match(/(\d{6})/)![1];
    const bad = code2 === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await post('/api/v1/auth/password/reset', { email: 'son@example.com', code: bad, newPassword: 'newpass34' });
    expect((await post('/api/v1/auth/password/reset', { email: 'son@example.com', code: code2, newPassword: 'newpass34' })).statusCode).toBe(400);

    // 만료 (15분)
    clock += 2 * 60_000;
    await post('/api/v1/auth/password/forgot', { email: 'son@example.com' });
    const code3 = mailer.sent.at(-1)!.text.match(/(\d{6})/)![1];
    clock += 16 * 60_000;
    expect((await post('/api/v1/auth/password/reset', { email: 'son@example.com', code: code3, newPassword: 'newpass34' })).statusCode).toBe(400);
    await app.close();
  });

  it('비밀번호 바꾸기: 지금 비밀번호 확인, 소셜로만 가입하고 이메일이 없으면 막는다', async () => {
    const { app, post } = setup();
    const son = (await post('/api/v1/auth/signup', { email: 'son@example.com', password: 'password1' })).json();
    const auth = (t: string) => ({ authorization: `Bearer ${t}` });
    const change = (t: string, body: object) => app.inject({ method: 'POST', url: '/api/v1/auth/password/change', payload: body as never, headers: auth(t) });
    expect((await change(son.accessToken, { currentPassword: 'nope', newPassword: 'newpass12' })).json().error).toBe('wrong_password');
    const ok = await change(son.accessToken, { currentPassword: 'password1', newPassword: 'newpass12' });
    expect(ok.statusCode).toBe(200);
    expect((await post('/api/v1/auth/refresh', { refreshToken: son.refreshToken })).statusCode).toBe(401);
    expect((await post('/api/v1/auth/refresh', { refreshToken: ok.json().refreshToken })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/password/change', payload: { newPassword: 'x'.repeat(9) } })).statusCode).toBe(401);

    const apple = (await post('/api/v1/auth/social', { provider: 'apple', token: mockSocialToken({ sub: 'a-1' }) })).json();
    expect((await change(apple.accessToken, { newPassword: 'newpass12' })).json().error).toBe('email_required');
    // 확인된 이메일을 받은 소셜 가입자는 비밀번호를 처음 설정할 수 있다
    const g = (await post('/api/v1/auth/social', { provider: 'google', token: mockSocialToken({ sub: 'g-1', email: 'g@example.com', emailVerified: true }) })).json();
    expect((await change(g.accessToken, { newPassword: 'newpass12' })).statusCode).toBe(200);
    expect((await post('/api/v1/auth/login', { email: 'g@example.com', password: 'newpass12' })).statusCode).toBe(200);
    await app.close();
  });
});

describe('운영 모드', () => {
  it('소셜 로그인·재설정 메일은 연결 전까지 준비 중으로 답하고, 개발용 메일함은 없다', async () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const app = buildApp({ authSecret: SECRET, corsOrigins: [] });
      const social = await app.inject({ method: 'POST', url: '/api/v1/auth/social', payload: { provider: 'kakao', token: mockSocialToken({ sub: 'k' }) } });
      expect(social.statusCode).toBe(501);
      expect((await app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', payload: { email: 'a@b.co' } })).statusCode).toBe(503);
      expect((await app.inject({ method: 'GET', url: '/api/v1/auth/dev/mail' })).statusCode).toBe(404);
      await app.close();
      // 테스트 서버: 테스트용 소셜 로그인만 열리고, 개발용 토큰·메일함은 그대로 닫혀 있다
      const test = buildApp({ authSecret: SECRET, corsOrigins: [], testServer: true });
      expect((await test.inject({ method: 'POST', url: '/api/v1/auth/social', payload: { provider: 'kakao', token: mockSocialToken({ sub: 'k' }) } })).statusCode).toBe(201);
      expect((await test.inject({ method: 'GET', url: '/api/v1/me', headers: { authorization: 'Bearer dev-me' } })).statusCode).toBe(401);
      expect((await test.inject({ method: 'GET', url: '/api/v1/auth/dev/mail' })).statusCode).toBe(404);
      await test.close();
    } finally {
      process.env.NODE_ENV = prev;
    }
  });
});
