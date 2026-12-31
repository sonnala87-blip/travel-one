/**
 * 화면 색·모양 토큰. 화면들은 C(색)와 kit의 s(공통 모양)를 읽는다.
 *
 * - 값은 고른 스타일(프리셋)의 '꾸미기' 10개 항목(글씨체·색·카드 모양·그림자·모서리·간격·아이콘·맨 위 카드·상단·아래 탭)과
 *   화면 모드(밝게/어둡게)로 정해진다. 바뀌면 applyTheme이 C를 통째로 바꾼 뒤 화면을 다시 그린다 (style/StyleProvider).
 *   그래서 C는 상수처럼 읽되 렌더할 때마다 읽어야 한다.
 * - 다크 모드는 프리셋과 따로: 색(팔레트)마다 밝은/어두운 두 벌이 있다. '(다크)' 색은 늘 어둡다.
 */

export type FontId = 'noto' | 'pretendard' | 'plex' | 'gothic' | 'gowun' | 'serif' | 'blackhan' | 'jua' | 'juanoto' | 'notoserif';
export type PaletteId = 'blue' | 'coral' | 'forest' | 'lavender' | 'sand' | 'lime' | 'mint' | 'paper' | 'sky' | 'night' | 'amber' | 'cover';
export type CardId = 'flat' | 'outline' | 'tinted' | 'glass' | 'brutal' | 'edge';
export type ShadowId = 'none' | 'soft' | 'float' | 'hard' | 'glow';
export type RadiusId = 'square' | 'small' | 'round' | 'soft' | 'pill';
export type DensityId = 'compact' | 'normal' | 'airy' | 'big' | 'xl';
export type IconId = 'chip' | 'line' | 'solid' | 'duo' | 'emoji';

/**
 * 화면 모양 (GPT 시안 2가지, Son 2026-12-31). plain: 원래 모양.
 * ticket: 1안 '오늘의 승차권' — 여행지 그림이 얹힌 승차권 카드와 점선.
 * cover: 2안 '여행지의 첫 장' — 먹색 머리, 카드 대신 선으로 나눈 종이.
 */
export type SkinId = 'plain' | 'ticket' | 'cover';
export const SKINS: Record<SkinId, string> = { plain: '기본', ticket: '승차권', cover: '여행지의 첫 장' };

/** 색 한 벌. */
export interface Swatch {
  bg: string;
  card: string;
  ink: string;
  mute: string;
  line: string;
  soft: string;
  acc: string;
  acc2: string;
  /** 강조색 위 글자. */
  on: string;
  /** 아이콘·글자로 쓸 강조색 (라임처럼 밝은 강조색은 진하게). */
  ai?: string;
  /** 색을 섞지 않고 그대로 쓴다: 테두리·그림자 없는 카드, 강조색 버튼 하나, 빨강은 경고에만 (시안 A, Son 2026-12-29). */
  calm?: boolean;
}

/** 어두운 색 한 벌 자동으로 만들기 (밝은 색의 강조색을 살려서). */
function darkOf(l: Swatch): Swatch {
  const acc = mix(l.acc, '#ffffff', 0.22);
  return {
    bg: mix('#101215', l.acc, 0.05),
    card: mix('#191c20', l.acc, 0.06),
    ink: '#ebedf0',
    mute: '#9ea5ae',
    line: mix('#2b3037', l.acc, 0.1),
    soft: mix('#23272d', l.acc, 0.1),
    acc,
    acc2: mix(l.acc2, '#ffffff', 0.2),
    on: '#0d0f12',
  };
}

const L = (s: Swatch) => s;
const PAL: Record<PaletteId, { name: string; light: Swatch; dark?: Swatch; darkOnly?: boolean }> = {
  blue: { name: '파랑', light: L({ bg: '#f4f5f7', card: '#ffffff', ink: '#111418', mute: '#5b636e', line: '#e3e6ea', soft: '#eef1f5', acc: '#0a5cff', acc2: '#00b4d8', on: '#ffffff' }), dark: { bg: '#0f1216', card: '#181c22', ink: '#e9edf2', mute: '#9aa4b1', line: '#2a3039', soft: '#232931', acc: '#5c8dff', acc2: '#2fd6c1', on: '#0b0e12' } },
  coral: { name: '노을 코랄', light: L({ bg: '#fff4ef', card: '#ffffff', ink: '#2a1714', mute: '#7d5f58', line: '#f3dcd3', soft: '#ffe9e1', acc: '#f0506e', acc2: '#ff9f43', on: '#ffffff' }) },
  forest: { name: '숲 초록', light: L({ bg: '#eef3ec', card: '#fbfdf9', ink: '#14261b', mute: '#56685c', line: '#d6e2d3', soft: '#e2ece0', acc: '#0f8a5f', acc2: '#c9a227', on: '#ffffff' }) },
  lavender: { name: '라벤더', light: L({ bg: '#f4f1ff', card: '#ffffff', ink: '#1d1638', mute: '#6a6287', line: '#e3ddfa', soft: '#ece6ff', acc: '#6d4aff', acc2: '#ff7ab6', on: '#ffffff' }) },
  sand: {
    name: '모래 베이지',
    light: L({ bg: '#f7f2e9', card: '#ffffff', ink: '#2b2419', mute: '#6b5f4f', line: '#e9e0d1', soft: '#f3ece0', acc: '#b04c13', acc2: '#8a7d6b', on: '#ffffff', calm: true }),
    // 밤 모래: 따뜻한 갈색 바탕에 모래빛 글자, 강조색은 밝힌 주황 하나
    dark: { bg: '#1a1611', card: '#25201a', ink: '#f2e9da', mute: '#bcae98', line: '#3a3228', soft: '#2f2820', acc: '#e98a4c', acc2: '#bcae98', on: '#1a1208', calm: true },
  },
  // 2안 '여행지의 첫 장': 종이와 먹색, 붉은 해 하나
  cover: {
    name: '종이와 먹 + 붉은 해',
    light: L({ bg: '#faf5e9', card: '#ffffff', ink: '#27251f', mute: '#645c50', line: '#d9cfbf', soft: '#efe8d9', acc: '#ac3722', acc2: '#8a7d6b', on: '#ffffff', calm: true }),
    dark: { bg: '#1c1a16', card: '#27241f', ink: '#f3ecdc', mute: '#b9ae9b', line: '#3d3830', soft: '#312d26', acc: '#ec7a60', acc2: '#b9ae9b', on: '#1c0f0a', calm: true },
  },
  lime: { name: '먹색 + 라임', light: L({ bg: '#efefea', card: '#ffffff', ink: '#111111', mute: '#5f5f5a', line: '#dcdcd5', soft: '#e9f6c4', acc: '#b5e61d', acc2: '#ff5b2e', on: '#111111', ai: '#4a7300' }), dark: { bg: '#101010', card: '#1b1b1a', ink: '#f0f0ea', mute: '#a3a39b', line: '#2e2e2b', soft: '#2a3214', acc: '#c4f03a', acc2: '#ff7b55', on: '#111111' } },
  mint: { name: '민트 바다', light: L({ bg: '#ebf7f6', card: '#ffffff', ink: '#0d2a2c', mute: '#55706f', line: '#cfe7e5', soft: '#dcf1ef', acc: '#0b8f8c', acc2: '#ffb547', on: '#ffffff' }) },
  paper: { name: '흰 종이 + 빨강', light: L({ bg: '#ffffff', card: '#ffffff', ink: '#141414', mute: '#6b6b6b', line: '#e4e4e4', soft: '#f3f3f3', acc: '#e03131', acc2: '#1c7ed6', on: '#ffffff' }), dark: { bg: '#0e0e0e', card: '#171717', ink: '#f2f2f2', mute: '#a0a0a0', line: '#2c2c2c', soft: '#222222', acc: '#ff5c5c', acc2: '#4dabf7', on: '#ffffff' } },
  sky: { name: '맑은 하늘', light: L({ bg: '#eaf3ff', card: '#ffffff', ink: '#0e2238', mute: '#5a6b80', line: '#d7e3f2', soft: '#e3eefc', acc: '#1f6fff', acc2: '#ff8a5b', on: '#ffffff' }) },
  night: { name: '밤 파랑 (다크)', darkOnly: true, light: L({ bg: '#0f1216', card: '#181c22', ink: '#e9edf2', mute: '#9aa4b1', line: '#2a3039', soft: '#232931', acc: '#5c8dff', acc2: '#2fd6c1', on: '#0b0e12' }) },
  amber: { name: '숯 + 호박 (다크)', darkOnly: true, light: L({ bg: '#141210', card: '#1f1c19', ink: '#f3ece2', mute: '#a89c8d', line: '#34302b', soft: '#2a2622', acc: '#ffb020', acc2: '#ff6b4a', on: '#1a1200' }) },
};

export const PALETTES = PAL;
export const paletteOf = (id: PaletteId, dark: boolean): Swatch => {
  const p = PAL[id] ?? PAL.sand;
  if (p.darkOnly) return p.light;
  return dark ? (p.dark ?? darkOf(p.light)) : p.light;
};
export const isDarkOnly = (id: PaletteId) => !!PAL[id]?.darkOnly;

/**
 * 글씨체. 주아·고운돋움은 앱에 들어 있고, 나머지는 처음 고를 때 내려받는다 (한 벌에 1~3MB).
 * head: 제목 글꼴 이름, body: 본문 글꼴 이름 (없으면 휴대폰 기본 글꼴). headPlain: 제목을 굵게 하지 않음 (원래 두꺼운 글꼴).
 */
export const FONTS: Record<FontId, { name: string; head?: string; body?: string; headPlain?: boolean; /** 이 크기부터 제목 글꼴 (기본 17). */ headMin?: number; files?: Record<string, string> }> = {
  noto: { name: '기본 고딕 (Noto Sans)' },
  pretendard: {
    name: '프리텐다드',
    head: 'Pretendard-ExtraBold',
    body: 'Pretendard-Regular',
    headPlain: true,
    files: {
      'Pretendard-Regular': 'https://raw.githubusercontent.com/orioncactus/pretendard/v1.3.9/packages/pretendard/dist/public/static/Pretendard-Regular.otf',
      'Pretendard-ExtraBold': 'https://raw.githubusercontent.com/orioncactus/pretendard/v1.3.9/packages/pretendard/dist/public/static/Pretendard-ExtraBold.otf',
    },
  },
  plex: {
    name: 'IBM Plex Sans KR',
    head: 'IBMPlexSansKR-Bold',
    body: 'IBMPlexSansKR-Regular',
    headPlain: true,
    files: {
      'IBMPlexSansKR-Regular': 'https://raw.githubusercontent.com/google/fonts/main/ofl/ibmplexsanskr/IBMPlexSansKR-Regular.ttf',
      'IBMPlexSansKR-Bold': 'https://raw.githubusercontent.com/google/fonts/main/ofl/ibmplexsanskr/IBMPlexSansKR-Bold.ttf',
    },
  },
  gothic: {
    name: '고딕 A1',
    head: 'GothicA1-ExtraBold',
    body: 'GothicA1-Regular',
    headPlain: true,
    files: {
      'GothicA1-Regular': 'https://raw.githubusercontent.com/google/fonts/main/ofl/gothica1/GothicA1-Regular.ttf',
      'GothicA1-ExtraBold': 'https://raw.githubusercontent.com/google/fonts/main/ofl/gothica1/GothicA1-ExtraBold.ttf',
    },
  },
  gowun: { name: '고운돋움', head: 'GowunDodum', body: 'GowunDodum' },
  serif: {
    name: '명조 제목 + 고딕 본문',
    head: 'NanumMyeongjo-ExtraBold',
    headPlain: true,
    files: { 'NanumMyeongjo-ExtraBold': 'https://raw.githubusercontent.com/google/fonts/main/ofl/nanummyeongjo/NanumMyeongjo-ExtraBold.ttf' },
  },
  blackhan: {
    name: '검은고딕 제목',
    head: 'BlackHanSans',
    headPlain: true,
    files: { BlackHanSans: 'https://raw.githubusercontent.com/google/fonts/main/ofl/blackhansans/BlackHanSans-Regular.ttf' },
  },
  juanoto: { name: '주아 제목 + 기본 고딕', head: 'Jua', headPlain: true, headMin: 24 },
  notoserif: { name: '본명조 제목 + 기본 고딕', head: 'NotoSerifKR', headPlain: true, headMin: 22 },
  jua: { name: '주아 제목 + 고운돋움', head: 'Jua', body: 'GowunDodum', headPlain: true },
};

/** 앱에 들어 있는 글꼴 (App에서 처음에 읽는다). */
export const BUNDLED_FONTS = {
  Jua: require('../../assets/fonts/Jua-Regular.ttf'),
  GowunDodum: require('../../assets/fonts/GowunDodum-Regular.ttf'),
  // 자주 쓰는 한글 2,350자와 앱에 나오는 글자만 남긴 본명조 (없는 글자는 휴대폰 글꼴로 보인다)
  NotoSerifKR: require('../../assets/fonts/NotoSerifKR-Bold.ttf'),
};

export const CARDS: Record<CardId, string> = { flat: '흰 카드', outline: '선만', tinted: '파스텔 채움', glass: '유리 (반투명)', brutal: '굵은 테두리', edge: '왼쪽 색 띠' };
export const SHADOWS: Record<ShadowId, string> = { none: '없음', soft: '살짝', float: '붕 뜬 그림자', hard: '진한 엇갈림', glow: '색 번짐' };
export const RADII: Record<RadiusId, { name: string; v: number; sm: number }> = {
  square: { name: '각지게', v: 4, sm: 4 },
  small: { name: '살짝 둥글게', v: 10, sm: 8 },
  round: { name: '둥글게', v: 16, sm: 10 },
  soft: { name: '더 둥글게', v: 22, sm: 14 },
  pill: { name: '아주 둥글게', v: 26, sm: 16 },
};
export const DENSITIES: Record<DensityId, { name: string; gap: number; pad: number; font: number }> = {
  compact: { name: '촘촘하게', gap: 8, pad: 12, font: 0.95 },
  normal: { name: '보통', gap: 12, pad: 16, font: 1 },
  airy: { name: '여유 있게', gap: 14, pad: 20, font: 1 },
  big: { name: '큰 글씨', gap: 14, pad: 18, font: 1.12 },
  xl: { name: '아주 큰 글씨', gap: 14, pad: 18, font: 1.22 },
};
export const ICONS: Record<IconId, string> = { chip: '옅은 네모 칸', line: '선만', solid: '색 동그라미', duo: '두 가지 색', emoji: '이모지' };

export interface Look {
  font: FontId;
  palette: PaletteId;
  card: CardId;
  shadow: ShadowId;
  radius: RadiusId;
  density: DensityId;
  icon: IconId;
  skin: SkinId;
}

export interface Tokens {
  /** 화면 모양. */
  skin: SkinId;
  /** 먹색 머리(2안)의 바탕·글자·흐린 글자. 다른 모양이면 없음. */
  hero?: string;
  onHero: string;
  heroMute: string;
  dark: boolean;
  bg: string;
  /** 카드가 아닌 바탕 칸 (입력칸·머리줄·탭). */
  card: string;
  /** 카드 바탕 (카드 모양에 따라 다름). */
  cardBg: string;
  ink: string;
  mute: string;
  line: string;
  accent: string;
  /** 두 번째 강조색 (그라데이션·두 가지 색 아이콘). */
  accent2: string;
  /** 강조색 위 글자. */
  onAccent: string;
  /** 아이콘·글자에 쓰는 강조색. */
  accentInk: string;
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
  /** 고른 칸·칩 바탕과 글자. */
  sel: string;
  onSel: string;
  /** 예산 막대: 쓴 돈·결제 예정·남은 일정·비상금·쓸 수 있는 돈. */
  bars: [string, string, string, string, string];
  /** 색을 하나만 쓰는 차분한 화면. */
  calm: boolean;
  placeholder: string;
  /** 카드 모서리. */
  radius: number;
  /** 버튼·입력칸 모서리. */
  radiusSm: number;
  /** 카드 테두리 굵기·색, 왼쪽 띠 굵기. */
  cardBorder: number;
  cardBorderColor: string;
  cardEdge: number;
  /** 카드 그림자 (CSS box-shadow 글). 없으면 undefined. */
  shadow?: string;
  /** 글자 크기 배율. */
  font: number;
  /** 카드 사이 간격·카드 안 여백. */
  gap: number;
  pad: number;
  icon: IconId;
  cardKind: CardId;
  /** 제목·본문 글꼴 (읽어 둔 것만, 없으면 휴대폰 기본). */
  fontHead?: string;
  fontBody?: string;
  headPlain: boolean;
  headMin: number;
}

const hex = (h: string) => {
  const n = parseInt(h.slice(1, 7), 16);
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
/** #rrggbb + 투명도 (0~1). */
export const alpha = (h: string, a: number) => `${h.slice(0, 7)}${Math.round(a * 255).toString(16).padStart(2, '0')}`;

/** 파스텔 채움 카드의 네 가지 색 (홈 카드마다 돌려 쓴다). 다른 카드 모양이면 그냥 카드 색. */
export function cardTone(n: number): string {
  if (C.cardKind !== 'tinted') return C.cardBg;
  const k = ((n % 4) + 4) % 4;
  const [c, t] = [
    [C.accent, C.dark ? 0.16 : 0.13],
    [C.accent2, C.dark ? 0.18 : 0.18],
    [C.accent, C.dark ? 0.24 : 0.22],
    [C.accent2, C.dark ? 0.1 : 0.09],
  ][k] as [string, number];
  return mix(C.card, c, t);
}

export function makeTokens(o: { dark: boolean; look: Look; fontsReady?: (name: string) => boolean }): Tokens {
  const lk = o.look;
  const dark = o.dark || isDarkOnly(lk.palette);
  const p = paletteOf(lk.palette, dark);
  const calm = !!p.calm;
  const sem = calm
    ? { spent: dark ? '#ff6b5e' : '#c4281c', scheduled: p.acc, reserve: mix(p.line, p.ink, 0.15), free: p.ink, warnBg: dark ? '#3a1f20' : '#fdeceb', okBg: p.soft, reviewBg: p.soft }
    : dark
    ? { spent: '#ff5a52', scheduled: '#f3b632', reserve: '#5d6671', free: '#2fcf8f', warnBg: '#3a1f20', okBg: '#123023', reviewBg: '#3a3115' }
    : { spent: '#e6261f', scheduled: '#f0a500', reserve: '#b9bfc7', free: '#00a05a', warnBg: '#fdeceb', okBg: '#e6f6ee', reviewBg: '#fff5d6' };
  const r = RADII[lk.radius] ?? RADII.round;
  const d = DENSITIES[lk.density] ?? DENSITIES.normal;
  const f = FONTS[lk.font] ?? FONTS.noto;
  const ready = o.fontsReady ?? (() => false);
  const cardKind = lk.card;
  const sc1 = dark ? 'rgba(0,0,0,0.35)' : 'rgba(16,24,40,0.10)';
  const sc2 = dark ? 'rgba(0,0,0,0.75)' : 'rgba(16,24,40,0.38)';
  const shadow = {
    // '없음'이어도 카드가 바탕에서 떠 보이도록 아주 옅은 그림자는 둔다 (밝은 화면)
    none: dark || calm ? undefined : `0px 1px 3px rgba(16,24,40,0.10)`,
    soft: `0px 1px 2px ${sc1}, 0px 4px 12px ${sc1}`,
    float: `0px 16px 32px -14px ${sc2}`,
    hard: `4px 4px 0px ${p.ink}`,
    glow: `0px 10px 30px -10px ${alpha(p.acc, 0.8)}`,
  }[lk.shadow];
  // 색 대비 (test-22): 파스텔 바탕 위 카드·칸·버튼이 묻히지 않게
  // - 바탕은 한 톤 진하게, 카드는 흰(밝은) 바탕에 가깝게 + 또렷한 테두리 + 옅은 그림자
  const line = calm ? p.line : mix(p.line, p.ink, dark ? 0.12 : 0.16);
  const cardBg =
    cardKind === 'outline' ? p.bg : cardKind === 'tinted' ? mix(p.card, p.acc, dark ? 0.08 : 0.04) : cardKind === 'glass' ? alpha(p.card, dark ? 0.72 : 0.78) : p.card;
  const cardBorder = cardKind === 'outline' ? 1.5 : cardKind === 'brutal' ? 2 : cardKind === 'glass' ? 1 : cardKind === 'tinted' ? 1.5 : calm ? 0 : 1;
  const cardBorderColor =
    cardKind === 'outline' ? mix(p.line, p.ink, 0.3) : cardKind === 'brutal' ? p.ink : cardKind === 'glass' ? (dark ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.9)') : cardKind === 'tinted' ? mix(p.line, p.acc, dark ? 0.35 : 0.3) : line;
  const cover = lk.skin === 'cover';
  return {
    skin: lk.skin,
    hero: cover ? (dark ? mix(p.bg, '#000000', 0.45) : p.ink) : undefined,
    onHero: !cover || dark ? p.ink : p.bg,
    heroMute: !cover || dark ? p.mute : p.line,
    dark,
    bg: cardKind === 'glass' ? mix(p.bg, p.acc, dark ? 0.08 : 0.07) : dark || calm ? p.bg : mix(p.bg, p.line, 0.45),
    card: p.card,
    cardBg,
    ink: p.ink,
    mute: p.mute,
    line,
    accent: p.ai && !dark ? p.ai : p.acc,
    accent2: p.acc2,
    onAccent: p.on,
    accentInk: p.ai && !dark ? p.ai : p.acc,
    essential: p.ai && !dark ? p.ai : p.acc,
    tint: mix(p.card, p.acc, dark ? 0.2 : 0.12),
    ...sem,
    soft: p.soft,
    soft2: mix(p.card, p.soft, 0.5),
    btn: calm ? p.acc : p.ink,
    onBtn: calm ? p.on : p.card,
    sel: p.ink,
    onSel: p.card,
    bars: calm ? [p.acc, mix(p.acc, p.card, 0.35), mix(p.acc, p.card, 0.62), mix(p.line, p.ink, 0.15), p.soft] : [sem.spent, sem.scheduled, p.ai && !dark ? p.ai : p.acc, sem.reserve, sem.free],
    calm,
    placeholder: mix(p.mute, p.bg, 0.35),
    radius: r.v,
    radiusSm: r.sm,
    cardBorder,
    cardBorderColor,
    cardEdge: cardKind === 'edge' ? 4 : 0,
    shadow,
    font: d.font,
    gap: d.gap,
    pad: d.pad,
    icon: lk.icon,
    cardKind,
    fontHead: f.head && ready(f.head) ? f.head : undefined,
    fontBody: f.body && ready(f.body) ? f.body : undefined,
    headPlain: !!f.headPlain,
    headMin: f.headMin ?? 17,
  };
}

export const DEFAULT_LOOK: Look = { font: 'juanoto', palette: 'sand', card: 'flat', shadow: 'none', radius: 'soft', density: 'airy', icon: 'line', skin: 'ticket' };

/** 지금 색. applyTheme이 값을 바꾼다. */
export const C: Tokens = makeTokens({ dark: false, look: DEFAULT_LOOK });

/** 예전 이름 (카드 모서리). */
export const R = 12;

const listeners = new Set<() => void>();
export function applyTheme(t: Tokens) {
  // 없어진 값(글꼴·그림자)도 지운다
  for (const k of Object.keys(C) as Array<keyof Tokens>) if (!(k in t)) delete (C as unknown as Record<string, unknown>)[k];
  Object.assign(C, t);
  listeners.forEach((f) => f());
}
/** kit 등 모듈 수준 스타일이 색이 바뀔 때 다시 만들도록. */
export function onThemeChange(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}
