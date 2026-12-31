/**
 * 화면 스타일 프리셋: 기본 스타일 6개(오늘의 승차권·여행지의 첫 장·포근한 베이지·한눈에 깔끔·여행 기분·길잡이)와 사용자가 만든 '나만의 프리셋'.
 *
 * 프리셋에는 '직접 꾸미기' 10개 항목(글씨체·색·카드 모양·그림자·모서리·간격·아이콘·맨 위 카드·상단·아래 탭),
 * 배치·탭 글자, 기능(처음 화면·금액 표시·오늘 예산),
 * '지금 여행' 화면 카드 순서가 들어간다. 화면 모드(밝게/어둡게/자동)는 프리셋에 넣지 않는다:
 * 어떤 프리셋을 고르거나 바꿔도 사용자가 고른 모드가 그대로 유지된다.
 */
import { CARDS, DENSITIES, FONTS, ICONS, PALETTES, RADII, SHADOWS, SKINS, type CardId, type DensityId, type FontId, type IconId, type Look, type PaletteId, type RadiusId, type ShadowId, type SkinId } from '../ui/theme';

export type WidgetId = 'budget' | 'next' | 'timeline' | 'photos' | 'todaySpent' | 'quick' | 'weather' | 'recent' | 'settle' | 'review' | 'guide' | 'recs';
/** 상단 ('지금 여행' 위쪽). */
export type HomeTop = 'title' | 'greet' | 'band' | 'photo' | 'center' | 'map';
/** 맨 위 카드 (쓸 수 있는 돈). */
export type BudgetCard = 'big' | 'solid' | 'gradient' | 'donut' | 'pass' | 'strip';
export type TabStyle = 'bar' | 'pill' | 'dot' | 'top' | 'block';

export interface StylePreset {
  id: string;
  name: string;
  /** 기본 스타일이면 true (고칠 때는 복사본을 만든다). */
  builtin?: boolean;
  /** 이 프리셋을 처음 만들 때 바탕이 된 기본 스타일. */
  base?: string;
  // 디자인 (직접 꾸미기 10개 항목)
  font: FontId;
  palette: PaletteId;
  card: CardId;
  shadow: ShadowId;
  radius: RadiusId;
  density: DensityId;
  icon: IconId;
  budget: BudgetCard;
  top: HomeTop;
  tab: TabStyle;
  // 디자인 (그 밖)
  /** 화면 모양: 홈·오늘·일정·지도의 카드와 머리 모양. */
  skin: SkinId;
  /** fold: 다음 일정과 오늘 쓸 돈만 크게, 나머지는 한 줄로 접어 둔다. */
  layout: 'list' | 'bento' | 'fold';
  tabLabels: boolean;
  // 기능
  startScreen: 'Home' | 'Plan' | 'Money';
  currencyFirst: 'krw' | 'local';
  todayBudget: 'left' | 'spent';
  /** '지금 여행' 화면에 보일 카드 (순서대로). 없는 건 꺼짐. */
  widgets: WidgetId[];
}

export const WIDGETS: Record<WidgetId, { name: string; text: string; half?: boolean }> = {
  budget: { name: '쓸 수 있는 돈', text: '자유롭게 쓸 수 있는 돈과 쓴 돈·예정·비상금' },
  next: { name: '다음 일정', text: '다음에 갈 곳과 시간', half: true },
  timeline: { name: '오늘 시간표', text: '오늘 갈 곳을 시간 순으로' },
  photos: { name: '남은 코스 사진', text: '아직 안 간 곳을 사진으로' },
  todaySpent: { name: '오늘 쓴 돈', text: '오늘 남은 돈 또는 쓴 돈', half: true },
  quick: { name: '빠른 버튼', text: '결제 추가·일정·예산·정산 바로 가기' },
  weather: { name: '날씨', text: '여행지 실시간 날씨·여행 날짜 예보', half: true },
  recent: { name: '최근 결제', text: '최근 결제 3건' },
  settle: { name: '정산', text: '동행자와 주고받을 돈', half: true },
  review: { name: '확인할 결제', text: '확인이 필요한 결제' },
  guide: { name: '사용 순서', text: 'Travel One 이렇게 써요' },
  recs: { name: '추천 여행·숙소', text: '여행지에 맞는 숙소·체험 (광고 자리)' },
};
export const ALL_WIDGETS = Object.keys(WIDGETS) as WidgetId[];

export const BUILTIN: StylePreset[] = [
  {
    // 앱을 처음 열 때 쓰는 기본 스타일 (GPT 시안 1안, Son 2026-12-31)
    id: 'ticket',
    name: '오늘의 승차권',
    builtin: true,
    skin: 'ticket',
    font: 'juanoto',
    palette: 'sand',
    card: 'flat',
    shadow: 'none',
    radius: 'soft',
    density: 'airy',
    icon: 'line',
    budget: 'pass',
    top: 'greet',
    tab: 'bar',
    layout: 'fold',
    tabLabels: true,
    startScreen: 'Home',
    currencyFirst: 'krw',
    todayBudget: 'left',
    widgets: ['next', 'todaySpent', 'review', 'recent', 'weather', 'budget', 'settle', 'guide', 'recs'],
  },
  {
    // GPT 시안 2안 (Son 2026-12-31)
    id: 'cover',
    name: '여행지의 첫 장',
    builtin: true,
    skin: 'cover',
    font: 'notoserif',
    palette: 'cover',
    card: 'flat',
    shadow: 'none',
    radius: 'square',
    density: 'airy',
    icon: 'line',
    budget: 'pass',
    top: 'greet',
    tab: 'top',
    layout: 'fold',
    tabLabels: true,
    startScreen: 'Home',
    currencyFirst: 'krw',
    todayBudget: 'left',
    widgets: ['next', 'todaySpent', 'review', 'recent', 'weather', 'budget', 'settle', 'guide', 'recs'],
  },
  {
    // 0.7.0까지의 기본 스타일. Son '내 조합 14'에서 시안 A(흰 카드·주황 하나·접어 두기)로 정리 (2026-12-29)
    id: 'sand',
    name: '포근한 베이지',
    builtin: true,
    skin: 'plain',
    font: 'juanoto',
    palette: 'sand',
    card: 'flat',
    shadow: 'none',
    radius: 'soft',
    density: 'airy',
    icon: 'line',
    budget: 'pass',
    top: 'greet',
    tab: 'bar',
    layout: 'fold',
    tabLabels: true,
    startScreen: 'Home',
    currencyFirst: 'krw',
    todayBudget: 'left',
    widgets: ['next', 'todaySpent', 'review', 'recent', 'weather', 'budget', 'settle', 'guide', 'recs'],
  },
  {
    id: 'clean',
    name: '한눈에 깔끔',
    builtin: true,
    skin: 'plain',
    font: 'noto',
    palette: 'blue',
    card: 'flat',
    shadow: 'soft',
    radius: 'round',
    density: 'normal',
    icon: 'chip',
    budget: 'big',
    top: 'title',
    tab: 'bar',
    layout: 'bento',
    tabLabels: true,
    startScreen: 'Home',
    currencyFirst: 'krw',
    todayBudget: 'left',
    widgets: ['budget', 'next', 'weather', 'todaySpent', 'settle', 'recent', 'review', 'guide', 'recs'],
  },
  {
    id: 'mood',
    name: '여행 기분',
    builtin: true,
    skin: 'plain',
    font: 'noto',
    palette: 'coral',
    card: 'flat',
    shadow: 'float',
    radius: 'soft',
    density: 'normal',
    icon: 'solid',
    budget: 'pass',
    top: 'photo',
    tab: 'pill',
    layout: 'list',
    tabLabels: true,
    startScreen: 'Home',
    currencyFirst: 'local',
    todayBudget: 'left',
    widgets: ['budget', 'next', 'photos', 'quick', 'recent', 'guide', 'recs'],
  },
  {
    id: 'guide',
    name: '길잡이',
    builtin: true,
    skin: 'plain',
    font: 'noto',
    palette: 'forest',
    card: 'edge',
    shadow: 'soft',
    radius: 'round',
    density: 'normal',
    icon: 'chip',
    budget: 'donut',
    top: 'map',
    tab: 'top',
    layout: 'list',
    tabLabels: true,
    startScreen: 'Home',
    currencyFirst: 'krw',
    todayBudget: 'spent',
    widgets: ['timeline', 'budget', 'next', 'weather', 'quick', 'review', 'guide'],
  },
];

export const DEFAULT_PRESET = 'ticket';

export type ModeSetting = 'light' | 'dark' | 'auto' | 'time';
export const MODE_LABEL: Record<ModeSetting, string> = { light: '밝게', dark: '어둡게', auto: '휴대폰 따라', time: '밤에만 (19시~7시)' };

export const OPTION_LABEL = {
  skin: SKINS,
  top: { title: '여행 이름', greet: '인사말 크게', band: '색 띠', photo: '여행지 사진', center: '가운데 + 정보 칩', map: '오늘 동선 지도' } as Record<HomeTop, string>,
  budget: { big: '큰 숫자 + 막대', solid: '강조색 채움', gradient: '그라데이션', donut: '원형 게이지', pass: '탑승권', strip: '한 줄 띠' } as Record<BudgetCard, string>,
  layout: { fold: '간단히 (접어 두기)', list: '한 줄씩', bento: '바둑판(벤토)' },
  tab: { bar: '기본 막대', pill: '떠 있는 알약', dot: '아이콘 + 점', top: '위쪽 선 표시', block: '강조 칸' } as Record<TabStyle, string>,
  tabLabels: { true: '보이기', false: '아이콘만' },
  startScreen: { Home: '홈', Plan: '일정', Money: '예산' },
  currencyFirst: { krw: '원화 먼저', local: '현지 통화 먼저' },
  todayBudget: { left: '남은 돈', spent: '쓴 돈' },
};

export const builtinOf = (id: string) => BUILTIN.find((p) => p.id === id);

/** 직접 꾸미기 10개 항목 (화면 스타일 화면과 무작위·요약에 쓴다). */
export type LookKey = 'font' | 'palette' | 'card' | 'shadow' | 'radius' | 'density' | 'icon' | 'budget' | 'top' | 'tab';
export const LOOK_ITEMS: Array<{ key: LookKey; name: string; options: Record<string, string> }> = [
  { key: 'font', name: '글씨체', options: Object.fromEntries(Object.entries(FONTS).map(([k, v]) => [k, v.name])) },
  { key: 'palette', name: '색', options: Object.fromEntries(Object.entries(PALETTES).map(([k, v]) => [k, v.name])) },
  { key: 'card', name: '카드 모양', options: CARDS },
  { key: 'shadow', name: '그림자', options: SHADOWS },
  { key: 'radius', name: '모서리', options: Object.fromEntries(Object.entries(RADII).map(([k, v]) => [k, v.name])) },
  { key: 'density', name: '간격·크기', options: Object.fromEntries(Object.entries(DENSITIES).map(([k, v]) => [k, v.name])) },
  { key: 'icon', name: '아이콘', options: ICONS },
  { key: 'budget', name: '맨 위 카드', options: OPTION_LABEL.budget },
  { key: 'top', name: '상단', options: OPTION_LABEL.top },
  { key: 'tab', name: '아래 탭', options: OPTION_LABEL.tab },
];

export const lookOf = (p: StylePreset): Look => ({ font: p.font, palette: p.palette, card: p.card, shadow: p.shadow, radius: p.radius, density: p.density, icon: p.icon, skin: p.skin });

/** 꾸미기 10개 항목과 화면 모양 뽑기 (시작점 불러오기). */
export const pickLook = (p: StylePreset): Pick<StylePreset, LookKey | 'skin'> => ({ ...(Object.fromEntries(LOOK_ITEMS.map((i) => [i.key, p[i.key]])) as Pick<StylePreset, LookKey>), skin: p.skin });

/** 무작위 조합. */
export function randomLook(): Pick<StylePreset, LookKey> {
  return Object.fromEntries(
    LOOK_ITEMS.map((i) => {
      const ks = Object.keys(i.options);
      return [i.key, ks[Math.floor(Math.random() * ks.length)]];
    }),
  ) as Pick<StylePreset, LookKey>;
}

/** '요약 복사'용 글. */
export const lookSummary = (p: StylePreset) => `Travel One UI 조합 (${p.name})\n` + LOOK_ITEMS.map((i) => `- ${i.name}: ${i.options[p[i.key] as string] ?? p[i.key]}`).join('\n');

/**
 * 예전(test-19까지) 프리셋을 새 항목으로 채운다: 강조 색 → 색, 모서리 → 모서리·카드 모양, 큰 글씨 → 간격·크기.
 * 모르는 값은 바탕 기본 스타일 값으로.
 */
export function normalizePreset(raw: StylePreset & { accent?: string; corner?: string; bigText?: boolean }): StylePreset {
  const base = builtinOf(raw.builtin ? raw.id : (raw.base ?? 'clean')) ?? builtinOf('sand')!;
  const p = { ...base, ...raw } as StylePreset & { accent?: string; corner?: string; bigText?: boolean };
  if (!raw.palette) {
    const m: Record<string, PaletteId> = { blue: 'blue', coral: 'coral', green: 'forest', purple: 'lavender', orange: 'sand', slate: 'paper' };
    p.palette = (raw.accent && m[raw.accent]) || base.palette;
  }
  if (!raw.radius) p.radius = raw.corner === 'square' ? 'square' : raw.corner === 'line' ? 'small' : base.radius;
  if (!raw.card) p.card = raw.corner === 'line' ? 'outline' : base.card;
  if (!raw.density) p.density = raw.bigText ? 'big' : base.density;
  for (const i of LOOK_ITEMS) if (!(String(p[i.key]) in i.options)) (p as unknown as Record<string, unknown>)[i.key] = base[i.key];
  if (!(p.skin in SKINS)) p.skin = base.skin;
  delete p.accent;
  delete p.corner;
  delete p.bigText;
  return p;
}
