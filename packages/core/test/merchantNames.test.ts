import { describe, expect, it } from 'vitest';
import { koreanMerchant, merchantLabel } from '../src/index.js';

describe('해외 가맹점 한글 이름', () => {
  it('자주 나오는 체인', () => {
    expect(koreanMerchant('LAWSON SHIBUYA2CHOME')).toBe('로손');
    expect(koreanMerchant('ファミリーマート新宿店')).toBe('패밀리마트');
    expect(koreanMerchant('DON QUIJOTE SHIBUYA')).toBe('돈키호테');
    expect(koreanMerchant('7-ELEVEN BANGKOK')).toBe('세븐일레븐');
    expect(merchantLabel('ICHIRAN SHINJUKU')).toBe('이치란 라멘 · ICHIRAN SHINJUKU');
  });
  it('모르는 이름·한글 이름은 그대로', () => {
    expect(koreanMerchant('SOME LOCAL SHOP')).toBeNull();
    expect(koreanMerchant('로손 시부야점')).toBeNull();
    expect(merchantLabel('라멘집')).toBe('라멘집');
  });
});
