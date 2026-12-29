/**
 * 화면별 사용법 문구. target은 그 화면의 <CoachSpot id>. 없으면 가운데 설명만 보인다.
 * 공통으로 쓰는 곳: back(화면 위 ‹ 뒤로), help(화면 위 ?), content(화면 첫 카드).
 */
export interface CoachStep {
  target?: string;
  title: string;
  text: string;
}

const back: CoachStep = { target: 'back', title: '뒤로 가기', text: '‹ 뒤로를 누르면 이전 화면으로 돌아가요. 휴대폰의 뒤로 버튼·뒤로 제스처도 똑같이 돼요.' };
const help: CoachStep = { target: 'help', title: '사용법 다시 보기', text: '이 ? 를 누르면 언제든 이 화면 사용법을 다시 볼 수 있어요.' };

/** 화면 하나짜리 설명 (뒤로 → 무엇을 하는 화면인지 → ?). */
const simple = (title: string, text: string, target = 'content'): CoachStep[] => [back, { target, title, text }, help];
/** 탭 화면은 뒤로 버튼이 없다. */
const tab = (title: string, text: string): CoachStep[] => [{ target: 'content', title, text }, help];

export const COACH_STEPS: Record<string, CoachStep[]> = {
  // 홈 (여행이 있을 때는 탭 '홈', 없을 때는 첫 화면)
  Home: [
    { title: 'Travel One에 오신 걸 환영해요', text: '여기서 여행을 계획하고, 다가오는 일정과 다녀온 추억을 관리하고, 여행 사진·동영상을 모아 볼 수 있어요.' },
    { target: 'plan', title: '1. 여행 계획하기', text: '예산·날짜·나라·도시·인원만 넣으면 앱이 항공편 → 호텔 → 맛집이 들어간 코스를 짜 줘요. 보고 고르기만 하면 돼요.' },
    { target: 'manage', title: '2. 내 일정 관리', text: '다가오는 여행의 D-day와 전체 일정, 다녀온 여행의 기록과 Memory(글·사진·동영상)를 봐요.' },
    { target: 'gallery', title: '3. 내 갤러리', text: '여행하며 올린 사진·동영상을 여행별로 모아 보여 줘요.' },
    { target: 'sound', title: '배경음', text: '배경음을 켜고 끌 수 있어요.' },
    { target: 'menu', title: '내 메뉴', text: '사람 모양 버튼을 누르면 계정·지갑·예산 설정·보고서·화면 스타일 같은 메뉴가 나와요 (예전 더보기 탭).' },
    { target: 'help', title: '사용법 다시 보기', text: '화면마다 오른쪽 위 ? 를 누르면 그 화면 사용법을 다시 볼 수 있어요.' },
  ],
  TripHome: simple('지금 여행 한눈에', '남은 예산, 다음 일정, 앱 사용 순서와 추천 숙소·체험이 있어요. 아래 탭에서 일정·예산·내역·정산으로 갈 수 있어요.'),

  // 여행 계획하기 (단계별)
  AutoPlan: [
    back,
    { target: 'form', title: '여행 조건 넣기', text: '나라·도시, 가는 날·오는 날, 인원, 전체 예산을 넣어요. 지난 여행 기록이 있으면 그 취향도 반영해요.' },
    { target: 'search', title: '항공편 찾기', text: '누르면 조건에 맞는 항공편부터 찾아 드려요.' },
    help,
  ],
  'AutoPlan:flights': [
    { target: 'tiers', title: '저가형·균형형·고급형', text: '가격·출발 시간대·직항 여부를 함께 따져 세 칸으로 나눴어요. 칸을 누르면 그 항공편만, 아래 줄에서 정렬 기준과 오름차순·내림차순을 바꿔요.' },
    { target: 'list', title: '1. 항공편 고르기', text: '가격·시간·직항 여부를 보고 마음에 드는 항공편을 누르세요. 고르면 그 항공편에 맞는 호텔을 찾아요.' },
    { target: 'back', title: '이전 단계로', text: '‹ 뒤로를 누르면 조건 입력으로 돌아가요. 단계마다 하나씩 돌아가요.' },
  ],
  'AutoPlan:hotels': [
    { target: 'map', title: '호텔 지도', text: '지도 번호는 아래 목록 번호와 같아요. 번호를 누르면 그 호텔로 내려가요. ★은 시내 중심이에요.' },
    { target: 'tiers', title: '저가형·균형형·고급형', text: '요금·성급·위치·평점을 함께 따져 나눴어요. 정렬 기준과 오름차순·내림차순도 바꿀 수 있어요.' },
    { target: 'list', title: '2. 호텔 고르기', text: '예산 안에 드는 호텔에 표시가 있어요. 누르면 주변 관광지로 코스를 여러 개 만들어요.' },
    { target: 'back', title: '이전 단계로', text: '‹ 뒤로를 누르면 항공편 고르기로 돌아가요.' },
  ],
  'AutoPlan:courses': [
    { target: 'map', title: '코스 지도', text: '펼친 코스의 하루 경로예요 (H는 호텔). 번호를 누르면 그 일정으로 내려가고, 일정을 고치면 경로도 바로 다시 그려요. 아래 날짜를 눌러 다른 날을 봐요.' },
    { target: 'list', title: '3. 코스 고르기', text: '명소·먹거리·여유 코스를 날짜별로 보여 줘요. 장소·맛집을 누르면 사진·주소·메뉴·지도·가는 길이 나와요.' },
    { target: 'edit', title: '일정 편집', text: '날짜 줄 오른쪽 ✏️ 편집을 누르면 카드마다 ▲▼(순서 옮기기)·✏️(다른 곳으로 바꾸기)·🗑️(지우기)가 나와요. 다 고치면 완료를 눌러요.' },
    { target: 'choose', title: '이 코스로 정하기', text: '마음에 드는 코스의 이 버튼을 누르면 일정이 만들어져요.' },
  ],

  // 내 일정 관리
  MyTrips: [
    back,
    { target: 'segments', title: '다가오는 일정 · 지나간 추억', text: '다가오는 일정에는 D-day와 전체 일정이, 지나간 추억에는 다녀온 여행 기록이 있어요.' },
    { target: 'list', title: '여행 카드', text: '카드를 누르면 날짜별 전체 일정을 펼쳐 보거나, 다녀온 여행의 기록·추억을 볼 수 있어요.' },
    help,
  ],
  'MyTrips:past': [
    { target: 'segments', title: '지나간 추억', text: '다녀온 여행은 그때 일정 그대로 기록돼요. 고칠 수는 없고 지우기만 할 수 있어요.' },
    { target: 'learn', title: '다음 여행에 반영', text: '기록에서 하루에 다닌 곳 수, 먹거리 비중, 직접 빼거나 넣은 곳을 배워 다음 코스를 짤 때 반영해요.' },
    { target: 'list', title: '여행 기록 보기', text: '누르면 일정 기록과 Memory(글·사진·동영상)를 볼 수 있어요.' },
  ],
  PastTrip: [
    back,
    { target: 'memory', title: 'Memory 남기기', text: '글과 사진·동영상을 올려 추억을 남겨요. 올린 사진·동영상은 내 갤러리에도 모여요.' },
    { target: 'schedule', title: '일정 기록', text: '여행이 끝났을 때 일정 그대로예요. 앱이 짜 준 것과 달라진 곳(직접 넣음·뺌)도 표시돼요. 고칠 수 없어요.' },
    { target: 'delete', title: '기록 지우기', text: '이 여행 기록과 추억을 지워요. 지우면 되돌릴 수 없어요.' },
  ],
  Style: [
    back,
    { target: 'content', title: '화면 모드', text: '밝게·어둡게·휴대폰 따라·밤에만 중에서 골라요. 어떤 스타일을 써도 이 모드가 그대로 유지돼요.' },
    { target: 'style-detail', title: '나만의 프리셋', text: '색·카드·탭·처음 화면을 바꾸면 지금 스타일을 바탕으로 나만의 프리셋이 저장돼요. 여러 개 만들어 이름을 붙일 수 있어요.' },
    help,
  ],
  Recap: [
    back,
    { target: 'recap-progress', title: '여행 돌아보기', text: '체크 몇 번으로 끝나요. 누를 때마다 저장되니 닫았다가 이어서 해도 돼요. 답은 다음 여행 계획에 반영해요.' },
    help,
  ],
  Gallery: [back, { target: 'content', title: '여행별 갤러리', text: 'Memory에 올린 사진·동영상이 여행별로 모여 있어요. 누르면 크게 보여요.' }, help],

  // 탭
  Plan: [
    { target: 'days', title: '날짜 고르기', text: '날짜를 누르면 그날 지도와 일정만 보여 줘요.' },
    { title: '일정 펼치기', text: '일정을 누르면 가는 법, 비용, 대안이 펼쳐지고 지도에 가는 순서가 주황색으로 표시돼요. 고치기와 순서 바꾸기도 거기 있어요.' },
    { target: 'menu-dots', title: '일정 메뉴', text: '일정 재설계, 도시 고치기, 이 사용법은 ⋯ 메뉴에 있어요.' },
  ],
  Money: tab('예산', '자유롭게 쓸 수 있는 돈, 쓴 돈·결제 예정·필수 지출, 분류별 예산을 보여 줘요. 오른쪽 위 + 결제 추가로 직접 넣어요.'),
  Transactions: tab('결제 내역', '카드 알림·명세서·예약 메일·직접 입력으로 모인 결제가 날짜별로 있어요. 누르면 상세를 봐요.'),
  Settlement: tab('동행·정산', '동행자를 초대하고, 누가 누구에게 얼마 보내면 되는지 계산해요.'),
  More: simple('내 메뉴', '예전 더보기 탭이에요. 화면 오른쪽 위 사람 모양 버튼으로 열어요. 지갑·예산 설정·보고서·계정 연결·데이터 권한 같은 설정이 모여 있어요. 사용법을 처음부터 다시 보고 싶으면 여기서 켜요.'),

  // 그 밖의 화면
  Trips: simple('내 여행', '여행을 바꾸거나 만들고 지워요. 초대 코드로 동행자 여행에 참여할 수도 있어요.'),
  TripSetup: simple('여행 정보', '나라·도시, 날짜, 동행자, 예산을 넣어요.'),
  Add: simple('결제 직접 추가', '금액·통화·분류를 넣어 결제를 기록해요. 영수증 사진도 붙일 수 있어요.'),
  TxDetail: simple('결제 상세', '결제 내용을 보고 분류·나누기를 고치거나 지울 수 있어요.'),
  Replan: simple('일정 재설계', '예산이 넘칠 것 같으면 더 싼 대체안으로 일정을 다시 짜 줘요.'),
  Review: simple('확인 필요', '자동으로 판단하기 어려운 결제를 확인해요.'),
  Wallet: simple('지갑', '현금·카드 잔액을 맞추고 환전을 기록해요.'),
  Budget: simple('예산 설정', '전체 예산과 분류별 예산을 정해요.'),
  Report: simple('보고서', '여행 지출을 정리해 보고 내보내요.'),
  Privacy: simple('데이터·권한', '어떤 데이터를 모으는지 보고 끄거나 지워요.'),
  Connections: simple('계정 연결', '카드사·예약 사이트 계정을 연결해 결제를 자동으로 모아요.'),
  Simulator: simple('결제 시뮬레이터', '예시 결제 알림을 보내 자동 기록을 시험해 봐요.'),
  Account: simple('내 계정', '로그인·로그아웃과 계정 정보를 봐요.'),
  CardAlerts: simple('카드 결제 알림', '카드 앱 결제 알림을 읽어 자동으로 기록해요 (안드로이드).'),
  StatementImport: simple('명세서 올리기', '카드 명세서 파일을 올리면 여행 기간 결제를 모아요.'),
  BookingInbox: simple('예약 메일 전달', '예약 확인 메일을 붙여 넣거나 전달하면 예약을 일정·결제에 넣어요.'),
};

