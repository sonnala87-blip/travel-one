/**
 * 화면 색·모양 토큰. 화면들은 C(색)와 kit의 s(공통 모양)를 읽는다.
 *
 * - 값은 고른 스타일(프리셋)과 화면 모드(밝게/어둡게)로 정해지고, 바뀌면 applyTheme이 C를 통째로 바꾼 뒤
 *   화면을 다시 그린다 (style/StyleProvider). 그래서 C는 상수처럼 읽되 렌더할 때마다 읽어야 한다.
 * - 다크 모드는 프리셋과 따로: 어떤 프리셋이든 밝은/어두운 두 벌을 만든다.
 */

export type AccentId = 'blue' | 'coral' | 'green' | 'purple' | 'orange' | 'slate';
export type Corner = 'round' | 'square' | 'line';

export const ACCENTS: Record<AccentId, { name: string; light: string; dark: string }> = {
  blue: { name: '파랑', light: '#0a5cff', dark: '#5c8dff' },
  coral: { name: '코랄', light: '#f0506e', dark: '#ff7a90' },
  green: { name: '초록', light: '#0f9d6b', dark: '#2fcf8f' },
  purple: { name: '보라', light: '#7048e8', dark: '#a48bff' },
  orange: { name: '주황', light: '#e8740c', dark: '#ffa14a' },
  slate: { name: '먹색', light: '#334155', dark: '#a9b8cc' },
};

export interface Tokens {
  dark: boolean;
  bg: string;
  card: string;
  ink: string;
  mute: string;
  line: string;
  accent: string;
  /** 강조 색을 옅게 깐 배경 (선택된 칸, 안내 카드). */
  tint: string;
  spent: string;
  scheduled: string;
  essential: string;
  reserve: string;
  free: string;
  warnBg: string;
  okBg: string;
  reviewBg: string;
  /** 칩·막대 바탕처럼 카드 안의 옅은 칸. */
  soft: string;
  /** 누르고 있을 때·한 단계 옅은 칸. */
  soft2: string;
  /** 기본 버튼 바탕과 글자. */
  btn: string;
  onBtn: string;
  placeholder: string;
  /** 카드 모서리. */
  radius: number;
  /** 버튼·입력칸 모서리. */
  radiusSm: number;
  /** 카드 테두리 굵기 (선만 스타일은 굵게). */
  cardBorder: number;
  /** 글자 크기 배율 (보통 1, 크게 1.12). */
  font: number;
}

const hex = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** a에 b를 t만큼 섞기. */
export function mix(a: string, b: string, t: number): string {
  const x = hex(a);
  const y = hex(b);
  return `#${x
    .map((v, i) => Math.round(v + (y[i] - v) * t))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function makeTokens(o: { dark: boolean; accent: AccentId; corner: Corner; bigText: boolean }): Tokens {
  const accent = ACCENTS[o.accent][o.dark ? 'dark' : 'light'];
  const base = o.dark
    ? {
        bg: '#0f1216',
        card: '#181c22',
        ink: '#e9edf2',
        mute: '#9aa4b1',
        line: '#2a3039',
        spent: '#ff5a52',
        scheduled: '#f3b632',
        reserve: '#5d6671',
        free: '#2fcf8f',
        warnBg: '#3a1f20',
        okBg: '#123023',
        reviewBg: '#3a3115',
        soft: '#232931',
        soft2: '#1e232a',
        btn: '#e9edf2',
        onBtn: '#111418',
        placeholder: '#6b7582',
      }
    : {
        bg: '#f4f5f7',
        card: '#ffffff',
        ink: '#111418',
        mute: '#5b636e',
        line: '#e3e6ea',
        spent: '#e6261f',
        scheduled: '#f0a500',
        reserve: '#b9bfc7',
        free: '#00a05a',
        warnBg: '#fdeceb',
        okBg: '#e6f6ee',
        reviewBg: '#fff5d6',
        soft: '#eef1f5',
        soft2: '#f6f7f9',
        btn: '#111418',
        onBtn: '#ffffff',
        placeholder: '#9aa3ae',
      };
  const line = o.corner === 'line';
  return {
    dark: o.dark,
    ...base,
    // 선만: 카드 바탕을 화면과 같게, 테두리를 진하게
    card: line ? base.bg : base.card,
    line: line ? (o.dark ? '#3a424d' : '#c9ced6') : base.line,
    accent,
    essential: accent,
    tint: mix(o.dark ? base.card : '#ffffff', accent, o.dark ? 0.2 : 0.1),
    radius: o.corner === 'square' ? 4 : o.corner === 'line' ? 10 : 16,
    radiusSm: o.corner === 'square' ? 4 : 10,
    cardBorder: line ? 1.5 : 0.5,
    font: o.bigText ? 1.12 : 1,
  };
}

/** 지금 색. applyTheme이 값을 바꾼다. */
export const C: Tokens = makeTokens({ dark: false, accent: 'blue', corner: 'round', bigText: false });

/** 예전 이름 (카드 모서리). */
export const R = 12;

const listeners = new Set<() => void>();
export function applyTheme(t: Tokens) {
  Object.assign(C, t);
  listeners.forEach((f) => f());
}
/** kit 등 모듈 수준 스타일이 색이 바뀔 때 다시 만들도록. */
export function onThemeChange(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}
