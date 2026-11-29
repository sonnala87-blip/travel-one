import { describe, expect, it } from 'vitest';
import {
  ConnectionRegistry,
  InMemorySecretStore,
  JST,
  SAMPLE_CONNECTORS,
  allowedAuthMethods,
  buildAuthorizeUrl,
  createPkcePair,
  createTokyoLedger,
  findSecretFields,
  preferredAuthMethod,
  refundGuide,
} from '../src/index.js';

const reg = () => {
  const secrets = new InMemorySecretStore();
  const r = new ConnectionRegistry(secrets, 'me', () => '2026-12-11T03:00:00Z');
  for (const c of SAMPLE_CONNECTORS) r.register(c);
  return { r, secrets };
};

describe('서비스 연결 (OAuth·토큰 우선)', () => {
  it('가장 안전한 로그인 방식을 고른다', () => {
    const by = (id: string) => SAMPLE_CONNECTORS.find((c) => c.id === id)!;
    expect(preferredAuthMethod(by('sample-hotel'))).toBe('oauth2');
    expect(preferredAuthMethod(by('sample-rail'))).toBe('api_token');
    expect(preferredAuthMethod(by('sample-ticket'))).toBe('password');
    // 카드사도 공식 연동(OAuth)이 있으면 그것이 우선
    expect(preferredAuthMethod(by('sample-card'))).toBe('oauth2');
    expect(preferredAuthMethod(by('sample-card-legacy'))).toBe('password');
    expect(allowedAuthMethods(by('sample-card-legacy'))).toEqual(['password', 'link_only']);
  });

  it('OAuth가 되는 곳에 비밀번호로 연결하려 하면 거부', async () => {
    const { r } = reg();
    await expect(r.connect('sample-hotel', { method: 'password', username: 'a', password: 'b' }, 'a***@mail.com')).rejects.toThrow(/oauth2/);
  });

  it('카드사 계정 연결: 공식 연동 우선, 비밀번호는 동의 후 기기에만', async () => {
    const { r, secrets } = reg();
    await expect(r.connect('sample-card', { method: 'password', username: 'a', password: 'b' }, 'me', { acknowledgedFinancialRisk: true })).rejects.toThrow(/oauth2/);
    const official = await r.connect('sample-card', { method: 'oauth2', accessToken: 'at', scopes: ['cards.transactions.read'] }, '샘플 카드 ****1234');
    expect(official.authMethod).toBe('oauth2');
    await expect(r.connect('sample-card-legacy', { method: 'password', username: 'a', password: 'b' }, 'me')).rejects.toThrow(/동의/);
    const legacy = await r.connect('sample-card-legacy', { method: 'password', username: 'a', password: 'b' }, 'me', { acknowledgedFinancialRisk: true });
    expect(await secrets.get(legacy.secretRef!)).toContain('"password":"b"');
    expect(JSON.stringify(r.toServer(legacy))).not.toContain('"b"');
  });

  it('비밀값은 기기 저장소에만, 서버로 가는 기록에는 없다', async () => {
    const { r, secrets } = reg();
    const conn = await r.connect('sample-ticket', { method: 'password', username: 'son', password: 'pw!' }, 's***');
    expect(await secrets.get(conn.secretRef!)).toContain('pw!');
    const wire = r.toServer(conn);
    expect(JSON.stringify(wire)).not.toContain('pw!');
    expect(wire).not.toHaveProperty('secretRef');
    expect(findSecretFields(wire)).toEqual([]);
    await r.disconnect(conn.connectionId);
    expect(secrets.size).toBe(0);
    expect(r.list()).toHaveLength(0);
  });

  it('OAuth 만료 시 다시 로그인 필요로 표시', async () => {
    const { r } = reg();
    const c = await r.connect('sample-hotel', { method: 'oauth2', accessToken: 'at', refreshToken: 'rt', expiresAt: '2026-12-11T02:00:00Z' }, 's***@mail.com');
    expect(r.refreshStatuses().map((x) => x.connectionId)).toEqual([c.connectionId]);
    expect(c.status).toBe('needs_reauth');
  });

  it('PKCE 인가 URL', async () => {
    const { verifier, challenge } = await createPkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    const url = new URL(buildAuthorizeUrl(SAMPLE_CONNECTORS[0], { redirectUri: 'travelone://oauth', state: 's1', codeChallenge: challenge }));
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('client_id')).toBe('travel-one-dev');
  });

  it('findSecretFields는 중첩된 비밀값도 찾는다', () => {
    expect(findSecretFields({ a: { password: 'x' }, token: 'y' })).toEqual(['a.password', 'token']);
  });
});

describe('환불 안내 (앱은 처리하지 않고 사이트로 이동만)', () => {
  it('예약 사이트 환불 페이지로 안내, 연결된 계정이면 표시', async () => {
    const l = createTokyoLedger();
    const t = l.ingest({ source: 'in_app', kind: 'purchase', externalTransactionId: 'BK-9', merchantName: '신주쿠 호텔 3~4박', amount: 360_000, currency: 'KRW', linkedBookingId: 'bk-hotel2', occurredAt: JST('2026-12-01T10:00') }).transaction!;
    const { r } = reg();
    await r.connect('sample-hotel', { method: 'oauth2', accessToken: 'at' }, 's***');
    const g = refundGuide(t, r.catalog(), r.list());
    expect(g.handledBy).toBe('user_on_site');
    expect(g.url).toBe('https://hotel.example.com/bookings/bk-hotel2/cancel');
    expect(g.connected).toBe(true);
    // 안내만 했을 뿐 예산은 그대로
    expect(l.summary().actualSpent).toBe(360_000);
  });

  it('판매처를 모르면 가맹점 직접 요청 + 카드사 바로가기', () => {
    const l = createTokyoLedger();
    const t = l.ingest({ source: 'notification', kind: 'auth', externalTransactionId: 'Z1', merchantName: '동네 카페', amount: 500, currency: 'JPY', maskedCard: '1234', occurredAt: JST('2026-12-11T09:00') }).transaction!;
    const g = refundGuide(t, SAMPLE_CONNECTORS, []);
    expect(g.connectorId).toBe('sample-card');
    expect(g.url).toBe('https://card.example.com/support');
    expect(g.steps[0]).toContain('동네 카페');
  });
});
