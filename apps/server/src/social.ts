/**
 * 소셜 로그인 확인 (카카오·애플·구글).
 *
 * 앱이 각 제공자 SDK로 받은 토큰을 서버가 확인해 제공자의 사용자 번호를 얻는다. 토큰은 저장하지 않는다.
 * - 카카오: 액세스 토큰으로 kapi.kakao.com/v2/user/me (회원번호, 확인된 이메일)
 * - 애플·구글: ID 토큰(JWT)을 제공자 공개키(JWKS)로 서명·aud·iss·만료 확인
 * 실제 제공자 연결은 연동 단계에서 붙인다. 지금은 개발·테스트용 MockSocialVerifier만 있다.
 */
import type { SocialProvider } from './store.js';

export const SOCIAL_PROVIDERS: SocialProvider[] = ['kakao', 'apple', 'google'];

export interface SocialProfile {
  subject: string;
  email: string | null;
  /** 제공자가 이메일을 확인했는지. 확인 안 된 이메일은 계정을 찾거나 합치는 데 쓰지 않는다. */
  emailVerified: boolean;
  name: string | null;
}

export class SocialTokenError extends Error {}

export interface SocialVerifier {
  /** 토큰이 틀리거나 만료면 SocialTokenError. */
  verify(provider: SocialProvider, token: string): Promise<SocialProfile>;
}

/**
 * 개발·테스트용: 'mock:' + base64url(JSON {sub, email?, emailVerified?, name?}) 토큰을 받는다.
 * 운영 모드에서는 쓰지 않는다 (buildApp이 막는다).
 */
export class MockSocialVerifier implements SocialVerifier {
  async verify(_provider: SocialProvider, token: string): Promise<SocialProfile> {
    if (!token.startsWith('mock:')) throw new SocialTokenError('토큰 형식이 맞지 않습니다');
    let v: { sub?: unknown; email?: unknown; emailVerified?: unknown; name?: unknown };
    try {
      v = JSON.parse(Buffer.from(token.slice(5), 'base64url').toString());
    } catch {
      throw new SocialTokenError('토큰을 읽지 못했습니다');
    }
    if (typeof v.sub !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(v.sub)) throw new SocialTokenError('사용자 번호가 없습니다');
    const email = typeof v.email === 'string' ? v.email.trim().toLowerCase() : null;
    return { subject: v.sub, email, emailVerified: !!email && v.emailVerified === true, name: typeof v.name === 'string' ? v.name.slice(0, 40) : null };
  }
}

export const mockSocialToken = (p: { sub: string; email?: string; emailVerified?: boolean; name?: string }) => `mock:${Buffer.from(JSON.stringify(p)).toString('base64url')}`;
