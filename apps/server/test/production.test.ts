/** 운영 서버 준비: 상태 확인 주소, 로그인 요청 제한, 메일 발송, 계정 삭제 때 멱등성 기록. */
import { describe, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { buildApp } from '../src/app.js';
import { BrevoMailer, mailerFromEnv } from '../src/mailer.js';
import { PostgresStore, fromPglite } from '../src/pgStore.js';
import { MemoryStore } from '../src/store.js';

const SECRET = 'x'.repeat(40);

describe('운영 서버', () => {
  it('/healthz는 로그인 없이 답한다', async () => {
    const r = await buildApp({ authSecret: SECRET }).inject({ url: '/healthz' });
    expect([r.statusCode, r.json()]).toEqual([200, { ok: true }]);
  });

  it('로그인 요청이 너무 많으면 429, 토큰 갱신은 막지 않는다', async () => {
    const app = buildApp({ authSecret: SECRET, authRateLimit: 2 });
    const post = (p: string) => app.inject({ method: 'POST', url: `/api/v1/auth/${p}`, payload: { email: 'a@b.co', password: 'nope' } });
    expect((await post('login')).statusCode).toBe(401);
    expect((await post('login')).statusCode).toBe(401);
    const blocked = await post('login?x=1');
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect((await post('refresh')).statusCode).toBe(400);
  });

  it('Brevo API로 보내고, 실패 오류에는 받는 사람과 코드가 없다', async () => {
    const f = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status: 201 }));
    const mail = { to: 'user@example.com', subject: '제목', text: '코드 123456' };
    await new BrevoMailer({ apiKey: 'dummy', from: 'app@example.com' }, f as never).send(mail);
    expect(f.mock.calls[0][0]).toBe('https://api.brevo.com/v3/smtp/email');
    expect(JSON.parse(String(f.mock.calls[0][1].body))).toEqual({ sender: { name: 'Travel One', email: 'app@example.com' }, to: [{ email: mail.to }], subject: mail.subject, textContent: mail.text, htmlContent: `<p>${mail.text}</p>` });
    const err = await new BrevoMailer({ apiKey: 'dummy', from: 'a@example.com' }, (async () => new Response('user@example.com', { status: 401 })) as never).send(mail).catch((e: Error) => e);
    expect(String(err)).toContain('401');
    expect(String(err)).not.toMatch(/user@example|123456/);
  });

  it('메일 설정은 둘 다 있거나 둘 다 없어야 한다', () => {
    expect(mailerFromEnv({})).toBeUndefined();
    expect(() => mailerFromEnv({ BREVO_API_KEY: 'dummy' })).toThrow('MAIL_FROM');
    expect(mailerFromEnv({ BREVO_API_KEY: 'dummy', MAIL_FROM: 'a@b.co' })).toBeInstanceOf(BrevoMailer);
  });

  it('메일 발송이 실패해도 가입 여부가 드러나지 않는다', async () => {
    const app = buildApp({ authSecret: SECRET, mailer: { send: async () => Promise.reject(new Error('x')) } });
    const post = (p: string, payload: object) => app.inject({ method: 'POST', url: `/api/v1/auth/${p}`, payload });
    await post('signup', { email: 'in@example.com', password: 'password1' });
    const a = await post('password/forgot', { email: 'in@example.com' });
    const b = await post('password/forgot', { email: 'out@example.com' });
    expect([a.statusCode, a.body]).toEqual([b.statusCode, b.body]);
  });

  it.each([
    ['메모리', () => new MemoryStore()],
    ['PostgreSQL', () => new PostgresStore(fromPglite(new PGlite() as never))],
  ])('계정을 지우면 그 사람의 멱등성 기록만 지운다 (%s)', async (_n, mk) => {
    const store = mk();
    await store.init();
    for (const key of ['u_1:POST:/x:a', 'u_12:POST:/x:a']) await store.commit({ trips: [], settings: [], idempotency: { key, status: 200, body: { a: 1 } } });
    await store.deleteUser('u_1', []);
    expect(await store.getIdempotency('u_1:POST:/x:a')).toBeNull();
    expect(await store.getIdempotency('u_12:POST:/x:a')).not.toBeNull();
  });
});
