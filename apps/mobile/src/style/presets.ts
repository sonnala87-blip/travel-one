/**
 * 화면 스타일 프리셋: 기본 스타일 3개(한눈에 깔끔·여행 기분·길잡이)와 사용자가 만든 '나만의 프리셋'.
 *
 * 프리셋에는 디자인(홈 위쪽·예산 카드·배치·색·모서리·글자·탭)과 기능(처음 화면·금액 표시·오늘 예산),
 * '지금 여행' 화면 카드 순서가 들어간다. 화면 모드(밝게/어둡게/자동)는 프리셋에 넣지 않는다:
 * 어떤 프리셋을 고르거나 바꿔도 사용자가 고른 모드가 그대로 유지된다.
 */
import type { AccentId, Corner } from '../ui/theme';

export type WidgetId = 'budget' | 'next' | 'timeline' | 'photos' | 'todaySpent' | 'quick' | 'weather' | 'recent' | 'settle' | 'review' | 'guide' | 'recs';
export type HomeTop = 'title' | 'photo' | 'map';
export type BudgetCard = 'big' | 'pass' | 'donut' | 'strip';

export interface StylePreset {
  id: string;
  name: string;
  /** 기본 스타일이면 true (고칠 때는 복사본을 만든다). */
  builtin?: boolean;
  /** 이 프리셋을 처음 만들 때 바탕이 된 기본 스타일. */
  base?: string;
  // 디자인
  top: HomeTop;
  budget: BudgetCard;
  layout: 'list' | 'bento';
  accent: AccentId;
  corner: Corner;
  bigText: boolean;
  tab: 'bar' | 'pill';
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
    id: 'clean',
    name: '한눈에 깔끔',
    builtin: true,
    top: 'title',
    budget: 'big',
    layout: 'bento',
    accent: 'blue',
    corner: 'round',
    bigText: false,
    tab: 'bar',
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
    top: 'photo',
    budget: 'pass',
    layout: 'list',
    accent: 'coral',
    corner: 'round',
    bigText: false,
    tab: 'pill',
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
    top: 'map',
    budget: 'donut',
    layout: 'list',
    accent: 'green',
    corner: 'round',
    bigText: false,
    tab: 'bar',
    tabLabels: true,
    startScreen: 'Home',
    currencyFirst: 'krw',
    todayBudget: 'spent',
    widgets: ['timeline', 'budget', 'next', 'weather', 'quick', 'review', 'guide'],
  },
];

export const DEFAULT_PRESET = 'clean';

export type ModeSetting = 'light' | 'dark' | 'auto' | 'time';
export const MODE_LABEL: Record<ModeSetting, string> = { light: '밝게', dark: '어둡게', auto: '휴대폰 따라', time: '밤에만 (19시~7시)' };

export const OPTION_LABEL = {
  top: { title: '제목만', photo: '여행지 사진', map: '오늘 동선 지도' } as Record<HomeTop, string>,
  budget: { big: '큰 숫자', pass: '탑승권', donut: '도넛', strip: '한 줄 띠' } as Record<BudgetCard, string>,
  layout: { list: '한 줄씩', bento: '바둑판(벤토)' },
  corner: { round: '둥글게', square: '각지게', line: '선만' } as Record<Corner, string>,
  bigText: { false: '보통', true: '크게' },
  tab: { bar: '막대', pill: '떠 있는 알약' },
  tabLabels: { true: '보이기', false: '아이콘만' },
  startScreen: { Home: '홈', Plan: '일정', Money: '예산' },
  currencyFirst: { krw: '원화 먼저', local: '현지 통화 먼저' },
  todayBudget: { left: '남은 돈', spent: '쓴 돈' },
};

export const builtinOf = (id: string) => BUILTIN.find((p) => p.id === id);
