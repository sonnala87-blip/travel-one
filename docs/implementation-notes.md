# v0.3 구현 노트 (0단계 · 도메인 엔진)

설계 문서(`docs/design-v0.3.md`)를 코드로 옮기면서 정한 것과 아직 남은 것을 정리한다.

## 구성 요소 ↔ 코드

| 설계 구성 요소 | 코드 |
| --- | --- |
| PaymentSourceAdapter / SimulatedAdapter | `packages/core/src/adapters.ts` |
| SignalParser (카드사 알림·문자) | `packages/core/src/parser.ts` |
| PiiRedactor | `packages/core/src/pii.ts` |
| TransactionReconciler (중복 점수·관련성) | `packages/core/src/reconcile.ts`, `ledger.ts`의 `ingest` |
| TransactionStateMachine | `packages/core/src/stateMachine.ts` |
| WalletService | `packages/core/src/wallet.ts` |
| BudgetCalculator | `TripLedger.summary()` (`ledger.ts`) |
| BudgetForecastEngine | `packages/core/src/forecast.ts` |
| ItineraryReplanner | `packages/core/src/replanner.ts` |
| SettlementService | `packages/core/src/settlement.ts`, `TripLedger.settlement()` |
| ReportService / 내보내기 | `packages/core/src/export.ts` |
| SyncQueue | `packages/core/src/sync.ts` |
| 서비스 연결 레지스트리 · 환불 안내 | `packages/core/src/connections.ts` |
| REST API (4절) | `apps/server/src/app.ts` |

## 필수 테스트 ↔ 테스트 코드

| # | 시나리오 | 위치 |
| --- | --- | --- |
| T-01 | 동일 결제 알림 중복 수신 | `packages/core/test/required.test.ts` |
| T-02 | 카드 승인 후 실제 청구 금액 변경 | 〃 |
| T-03 | 전체 결제 취소 (+ 취소 신호 순서 뒤바뀜) | 〃 |
| T-04 | 부분 환불 | 〃 |
| T-05 | 영수증과 카드 결제 중복 | 〃 |
| T-06 | 현금 환전 및 사용 | 〃 |
| T-07 | 교통카드 충전 및 사용 | 〃 |
| T-08 | 해외 결제 환율 차이 | 〃 |
| T-09 | 여행과 무관한 결제 제외 | 〃 |
| T-10 | 오프라인 결제 내역 등록 | 〃 + `apps/server/test/api.test.ts` (대기열 재전송) |
| T-11 | 사용자 수동 수정 및 복원 | `packages/core/test/required.test.ts` |
| T-12 | 예산 초과에 따른 일정 재설계 | 〃 + `apps/server/test/api.test.ts` (승인 흐름) |
| T-13 | 동행자 간 공동 경비 동기화 | `apps/server/test/api.test.ts` |
| T-14 | 정산 금액 계산 | `packages/core/test/required.test.ts` |
| T-15 | 사용자 권한 철회 | 〃 + `apps/server/test/api.test.ts` (멤버별) |
| T-16 | 결제 정보 삭제 | 〃 + `apps/server/test/api.test.ts` (내 데이터만) |

## 이번에 정한 규칙

- **보증금·임시 승인**: 실제 지출에서 빼고 `onHold`(보류 중)로 따로 보여준다. 매입되면 그때 지출에 들어가고, 해제되면 사라진다.
- **공동 경비**: 개인 예산에는 본인 분담액만 들어간다. 분담은 균등(기본)·비율·금액 지정. 끝자리 차액은 결제자에게.
- **수동 입력**: 사용자가 직접 넣은 거래끼리는 중복으로 보지 않는다. 자동 수집 거래와 겹쳐 보이면 자동 병합하지 않고 '중복 의심'으로 확인을 요청한다.
- **환불은 앱이 처리하지 않는다** (Son 결정, 2026-11-29): 환불 신청·등록 API는 없다. `GET /transactions/{id}/refund-guide`가 해당 예약·판매 사이트의 환불 페이지로 이동만 안내하고, 사용자가 직접 신청한다. 실제 환불은 카드사 알림·명세서 신호로 감지될 때만 예산에 반영된다. 감지된 환불의 기준통화 금액은 원거래 유효 금액의 비율로 잡고, 환불일 환율과의 차이는 `fxDifference`로 기록하며, 명세서가 확정 금액을 주면 그 값이 우선한다.
- **명세서에만 있는 결제**: 승인 알림이 없던 결제는 확정 거래로 새로 등록한다.
- **취소가 승인보다 먼저 온 경우**: 대기시켰다가 같은 외부 거래 ID의 승인이 오면 합친다.
- **수집 권한 기본값**: `sms`, `bank_api`는 꺼짐 (정책·제휴 검증 전).
- **결제 정보 삭제(서버)**: 요청한 멤버가 올린 거래와 원본 신호만 지운다. 그 멤버가 결제한 공동 경비도 함께 사라지며, 다른 동행자의 정산 기록을 익명으로 남길지는 미결.

## 서비스 연결 (MCP 등록하듯 계정 연결)

Travel One은 각 사이트·서비스로 가는 연결의 편의만 제공한다. 사용자는 예약·교통·입장권 사이트 계정을 미리 연결해 두고, 앱은 예약 불러오기와 환불·예약 관리 페이지 바로가기에 쓴다.

로그인 연동은 더 안전한 방식부터 쓴다 (Son 승인, 2026-11-29):

1. **OAuth 2.0 + PKCE**: 가능하면 항상. 앱은 비밀번호를 보지 않는다.
2. **API 토큰 / 앱 비밀번호**: 사이트가 발급하는 경우.
3. **아이디·비밀번호**: 위 둘이 없는 사이트만. 기기 보안 저장소(iOS Keychain / Android Keystore)에만 두고 서버로 보내지 않는다. 더 안전한 방식이 있는 사이트에서는 거부한다.
4. **카드사·은행** (Son 결정, 2026-11-29: 카드사 계정도 연결): 공식 연동(마이데이터 등 OAuth·토큰)을 먼저 쓴다. 공식 연동이 없는 곳만 아이디·비밀번호를 받되, 사용자의 명시적 동의(`acknowledgedFinancialRisk`)가 있어야 하고 기기 보안 저장소에만 둔다. 전체 카드번호·CVC·카드 비밀번호는 여전히 받지 않는다. v0.3 보안 요구사항 8절의 '금융기관 로그인 정보 미수집'은 이 결정으로 바뀌었다.

   비밀번호 방식 카드사 연동(화면 스크래핑)은 카드사 약관·전자금융 관련 법규 검토가 필요해, 실제 적용 전에 확인한다 (설계 문서 11절 미결 사항).

서버(`/api/v1/connectors`, `/api/v1/me/connections`)는 연결 메타데이터만 저장하고, 요청에 비밀번호·토큰 필드가 있으면 400으로 거부한다. 커넥터 목록은 지금 예시(`example.com`)뿐이며, 실제 제휴 사이트는 정보가 확정되면 추가한다.

## 앱 화면 (apps/mobile)

| 화면 | 파일 |
| --- | --- |
| S-01 예산 대시보드 | `src/screens/DashboardScreen.tsx` |
| S-02 예산 설정 | `src/screens/BudgetScreen.tsx` |
| S-03 거래 목록 | `src/screens/TransactionsScreen.tsx` |
| S-04 거래 상세·편집 (환불 안내) | `src/screens/TxDetailScreen.tsx` |
| S-05 수동 지출 추가 | `src/screens/AddExpenseScreen.tsx` |
| S-06 확인 필요 함 | `src/screens/ReviewScreen.tsx` |
| S-07 지갑 | `src/screens/WalletScreen.tsx` |
| S-08 일정 재설계 | `src/screens/ReplanScreen.tsx` |
| S-09 동행·정산 | `src/screens/SettlementScreen.tsx` |
| S-10 보고서·내보내기 | `src/screens/ReportScreen.tsx` |
| S-11 데이터·권한 | `src/screens/PrivacyScreen.tsx` |
| S-12 계정 연결 | `src/screens/ConnectionsScreen.tsx` |
| 결제 시뮬레이터 | `src/screens/SimulatorScreen.tsx`, `src/simulator.ts` |

- 탭: 홈(S-01) · 내역(S-03) · 추가(S-05) · 정산(S-09) · 더보기. 나머지는 스택 화면.
- 상태: `src/store.tsx`가 `TripLedger`를 기기 안에 들고, `ledger.subscribe`로 화면을 다시 그린다. 서버 동기화(`SyncQueue`)와 로컬 암호화 저장은 1단계.
- 자동 등록 알림(토스트)은 5초 뒤 사라지고, 누르면 거래 상세로 간다. 삭제는 같은 토스트의 ‘되돌리기’로 취소.
- 계정 연결의 비밀값은 `expo-secure-store`(Keychain/Keystore, 이 기기에서만, 잠금 해제 시에만)로 저장. 웹 미리보기는 메모리 저장소.
- 공식 로그인(OAuth)은 미리보기에서 가상 토큰으로 연결한다. 실제 PKCE 로그인 화면 연결은 제휴 확정 후.
- 웹 미리보기에서 OS 수집 가능 여부는 안드로이드 기준으로 보여준다.

## 아직 안 한 것 (1단계 이후)

- 실제 제휴 사이트 커넥터, OAuth 콜백 처리와 토큰 갱신, 연결된 계정으로 예약 자동 불러오기.
- 서버가 사용자 대신 사이트에 접속해야 하는 기능(백그라운드 동기화)이 필요해지면 서버 쪽 토큰 보관(KMS 암호화) 여부를 따로 결정.

- 저장소는 메모리. PostgreSQL·Redis, 저장 데이터 암호화는 1단계.
- 인증은 개발용 `Bearer dev-<userId>` 토큰. OAuth 2.0은 1단계.
- 동행자 동기화는 변경 피드(`GET /trips/{id}/changes?since=`) 폴링. WebSocket/푸시는 1단계.
- PDF 내보내기는 인쇄용 HTML을 돌려준다 (`x-pdf-pending: true`). PDF 렌더러와 명세서 PDF 가져오기는 1단계.
- 잘못된 자동 병합 분리(`POST /transactions/{id}/split`) 미구현.
- 지갑 잔액 맞추기 경로는 지갑 id가 여행 안에서만 유일해서 `/trips/{tripId}/wallets/{walletId}/adjust`로 바꿨다.
- 실제 OS 수집 모듈(Kotlin NotificationListenerService, Swift Share Extension). 앱 화면은 들어갔고 수집 모듈만 남음.
- 앱: 영수증 촬영(OCR), 일자별 예산 달력, 기기 로컬 암호화 저장, 서버 동기화 연결.
- v0.1·v0.2 요구사항 통합 (문서 대기 중).
