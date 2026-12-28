/** 더보기 메뉴 */
import React from 'react';
import { useNavigation } from '@react-navigation/native';
import { useApp } from '../store';
import { money, won } from '../format';
import { Card, ListItem, Screen, Sub } from '../ui/kit';
import type { Nav, RootStack } from '../navigation';
import { useCoach } from '../ui/Coach';
import { useStyle } from '../style/StyleProvider';
import { MODE_LABEL } from '../style/presets';

export function MoreScreen() {
  const nav = useNavigation<Nav>();
  const { ledger: l, connections, user, showToast } = useApp();
  const coach = useCoach();
  const { preset, mode, structure } = useStyle();
  const review = l.summary().needsReviewCount;
  const wallets = l.wallets.list();
  const items: Array<{ to: keyof RootStack; icon: string; title: string; subtitle?: string }> = [
    { to: 'Account', icon: '👤', title: user ? user.name : '로그인·가입', subtitle: user ? (user.email ?? '소셜 로그인') : '로그인하지 않음 · 이 기기에만 저장 중' },
    ...(structure.id !== 'classic' ? [{ to: 'Hub' as const, icon: '🏠', title: '여행 홈', subtitle: '여행 계획하기 · 영상 · 추천 · 내 갤러리' }] : []),
    { to: 'MyTrips', icon: '🗓️', title: '내 일정 관리', subtitle: '다가오는 일정 D-day · 지나간 추억' },
    { to: 'Gallery', icon: '🖼️', title: '내 갤러리', subtitle: '여행별 사진·동영상' },
    { to: 'Trips', icon: '🧳', title: '내 여행', subtitle: '여행 바꾸기 · 새 여행 만들기' },
    { to: 'TripSetup', icon: '✏️', title: '여행 정보', subtitle: `${l.trip.days}일 · 동행 ${l.trip.members.length}명` },
    { to: 'Add', icon: '➕', title: '결제 직접 추가', subtitle: '현금·영수증 사진·수동 입력' },
    { to: 'CardAlerts', icon: '🔔', title: '카드 결제 알림', subtitle: '알림을 읽어 자동 등록 · 문구 붙여넣기' },
    { to: 'StatementImport', icon: '📑', title: '명세서 올리기', subtitle: 'CSV·엑셀로 확정 금액 반영' },
    { to: 'BookingInbox', icon: '✉️', title: '예약 메일 전달', subtitle: '항공권·숙소 예약 메일을 전달해 등록' },
    { to: 'Review', icon: '🔎', title: '확인 필요 함', subtitle: review ? `${review}건 확인 필요` : '확인할 결제 없음' },
    { to: 'Wallet', icon: '💴', title: '지갑 (현금·교통카드)', subtitle: wallets.map((w) => money(w.balance, w.currency)).join(' · ') || '지갑 없음' },
    { to: 'Replan', icon: '🗺️', title: '일정 재설계' },
    { to: 'Budget', icon: '🎯', title: '예산 설정', subtitle: `전체 ${won(l.budget.total)}` },
    { to: 'Report', icon: '📄', title: '보고서·내보내기' },
    { to: 'Connections', icon: '🔗', title: '계정 연결', subtitle: `${connections.list().length}개 연결됨 · 예약 사이트·카드사` },
    { to: 'Style', icon: '🎨', title: '화면 스타일', subtitle: `${structure.name} · ${preset.name} · ${MODE_LABEL[mode]}` },
    { to: 'Privacy', icon: '🛡️', title: '데이터·권한' },
    { to: 'Simulator', icon: '🧪', title: '결제 시뮬레이터', subtitle: '실제 결제 없이 알림·문자·영수증 흉내 내기' },
  ];
  return (
    <Screen>
      <Card style={{ paddingVertical: 4 }}>
        {items.map((it) => (
          <ListItem key={it.to} icon={it.icon} title={it.title} subtitle={it.subtitle} onPress={() => (it.to === 'TripSetup' ? nav.navigate('TripSetup', { edit: true }) : nav.navigate(it.to as never))} testID={`more-${it.to}`} />
        ))}
      </Card>
      <Card style={{ paddingVertical: 4 }}>
        <ListItem
          icon="❓"
          title="사용법 처음부터 다시 보기"
          subtitle="화면마다 처음 들어갈 때 사용법이 다시 나와요"
          onPress={() => {
            coach?.resetSeen();
            showToast({ text: '이제 화면마다 사용법이 다시 나와요' });
            coach?.start();
          }}
          testID="more-coach-reset"
        />
      </Card>
      <Sub>장소·식당·숙소 위치: © OpenStreetMap contributors (ODbL), Overture Maps · 평년 날씨: NOAA GSOD</Sub>
      <Sub>Travel One v0.5 · {l.trip.name}</Sub>
    </Screen>
  );
}
