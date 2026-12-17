/**
 * 화면 구조 4가지 (Son 결정 2026-12-15: 시안 A·B·C를 모두 넣고 사용자가 고른다).
 * - today  A 오늘 중심: 첫 화면이 오늘 할 일. 홈·지금 여행을 하나로. 예산·내역은 '지갑' 탭 하나로.
 * - map    B 지도 중심: 첫 화면이 지도 + 아래 시트. 탭 4개 (정산은 지갑 안).
 * - assist C AI 동행: 첫 화면이 여행 비서 (제안 카드 + 물어보기). 일정은 첫 화면 안. 탭 4개.
 * - classic 예전 구조 (test-20까지): 홈·일정·예산·내역·정산.
 * 오늘·지도·AI 동행에는 맨 앞에 '홈' 탭(Start: 가까운 여행 + 광고 칸)이 있고, 마지막 탭은 '더 보기'(Me). 예전 구조는 첫 탭이 원래 홈이라 그대로.
 *
 * 탭 이름(route)은 모든 구조에서 같은 것을 쓰고, 그 구조에 없는 탭은 숨긴 채 다른 탭으로 묶는다
 * (예: A에서 navigate('Transactions')는 지갑 탭의 '내역'으로 열린다).
 */
export type LayoutId = 'today' | 'map' | 'assist' | 'classic';
export type TabRoute = 'Start' | 'Home' | 'Plan' | 'Money' | 'Transactions' | 'Settlement' | 'Me';

export interface LayoutDef {
  id: LayoutId;
  name: string;
  desc: string;
  /** 보이는 탭 순서와 이름. */
  tabs: Array<{ route: TabRoute; label: string; title: string }>;
  /** 숨긴 탭 → 대신 불이 들어오는 탭. */
  hidden: Partial<Record<TabRoute, TabRoute>>;
}

export const LAYOUTS: LayoutDef[] = [
  {
    id: 'today',
    name: '오늘 중심',
    desc: '열면 지금·다음 할 일이 먼저 보여요. 예산과 결제 내역은 지갑 탭 하나에.',
    tabs: [
      { route: 'Start', label: '홈', title: '홈' },
      { route: 'Home', label: '오늘', title: '오늘' },
      { route: 'Plan', label: '일정', title: '일정' },
      { route: 'Money', label: '지갑', title: '지갑' },
      { route: 'Settlement', label: '함께', title: '동행·정산' },
      { route: 'Me', label: '더 보기', title: '더 보기' },
    ],
    hidden: { Transactions: 'Money' },
  },
  {
    id: 'map',
    name: '지도 중심',
    desc: '열면 지도가 먼저 보이고, 오늘 일정과 돈은 아래 시트에. 탭 4개.',
    tabs: [
      { route: 'Start', label: '홈', title: '홈' },
      { route: 'Home', label: '지도', title: '지도' },
      { route: 'Plan', label: '일정', title: '일정' },
      { route: 'Money', label: '지갑', title: '지갑' },
      { route: 'Me', label: '더 보기', title: '더 보기' },
    ],
    hidden: { Transactions: 'Money', Settlement: 'Money' },
  },
  {
    id: 'assist',
    name: 'AI 동행',
    desc: '열면 여행 비서가 오늘 할 일과 제안을 보여 주고, 물어보면 알맞은 화면으로 데려가요.',
    tabs: [
      { route: 'Start', label: '홈', title: '홈' },
      { route: 'Home', label: '여행', title: '여행' },
      { route: 'Money', label: '지갑', title: '지갑' },
      { route: 'Settlement', label: '함께', title: '동행·정산' },
      { route: 'Me', label: '더 보기', title: '더 보기' },
    ],
    hidden: { Plan: 'Home', Transactions: 'Money' },
  },
  {
    id: 'classic',
    name: '예전 구조',
    desc: 'test-20까지의 홈·일정·예산·내역·정산 탭 5개.',
    tabs: [
      { route: 'Home', label: '홈', title: '홈' },
      { route: 'Plan', label: '일정', title: '일정' },
      { route: 'Money', label: '예산', title: '예산' },
      { route: 'Transactions', label: '내역', title: '결제 내역' },
      { route: 'Settlement', label: '정산', title: '동행·정산' },
    ],
    hidden: { Me: 'Home', Start: 'Home' },
  },
];

export const DEFAULT_LAYOUT: LayoutId = 'today';
export const layoutOf = (id: string | undefined): LayoutDef => LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0];

/** 지갑 탭 안 칸: 구조마다 다르다. */
export type WalletSeg = 'budget' | 'list' | 'cash' | 'settle';
export function walletSegs(id: LayoutId): Array<{ value: WalletSeg; label: string }> {
  if (id === 'map') return [ { value: 'budget', label: '예산' }, { value: 'list', label: '내역' }, { value: 'settle', label: '정산' } ];
  return [ { value: 'budget', label: '예산' }, { value: 'list', label: '내역' }, { value: 'cash', label: '현금·교통카드' } ];
}
