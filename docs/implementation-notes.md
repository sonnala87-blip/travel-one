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

## 데이터 저장·로그인

**서버 저장** (`apps/server/src/store.ts`, `pgStore.ts`, `migrations.ts`)

- 서버는 요청을 메모리의 원장으로 처리하고, 쓰기 요청이 성공하면 **응답을 보내기 전에** 바뀐 여행·사용자 설정·멱등성 기록을 한 트랜잭션으로 저장한다. 저장에 실패하면 메모리를 저장소 상태로 되돌리고 503을 돌려준다. 응답한 변경이 사라지지 않는다.
- 시작할 때 저장소에서 전부 되살린다. 재시작 뒤에도 중복 판정 지문, 순서 뒤바뀐 취소 신호, 거래 id 순번, 변경 피드, 멱등성 응답이 이어진다 (`TripLedger.exportState()/fromState()`).
- 여행 원장은 `trip.state`(JSONB)에 통째로 저장하고, 조회·보고용으로 거래를 `transaction` 테이블(설계 3.2 필드)에 펼쳐 둔다. 멤버는 `trip_member`.
- 여러 서버 인스턴스를 대비해 `trip.version`으로 낙관적 잠금을 건다. 다른 인스턴스가 먼저 저장했으면 409 `store_conflict`로 알리고 최신 상태를 다시 읽는다. 지금은 단일 인스턴스 운영을 전제로 하고, 여러 대로 늘릴 때는 여행 단위로 요청을 한 인스턴스에 몰거나 매 요청 DB에서 읽도록 바꾼다.
- 저장소 선택 (`src/main.ts`): `DATABASE_URL`이 있으면 PostgreSQL. 없으면 개발용 내장 PostgreSQL(PGlite)을 `./.data/pg`에 저장한다. 운영 모드(`NODE_ENV=production`)에서는 `DATABASE_URL`이 필수다.
- 비밀번호·카드사 토큰 같은 계정 연결 비밀값 컬럼은 없다 (테스트로 확인).
- 처리 중 작업(`/jobs`)은 아직 메모리에만 있다.

**로그인** (`apps/server/src/auth.ts`)

| 요청 | 설명 |
| --- | --- |
| `POST /api/v1/auth/signup` | `{email, password, name}` → 201 `{accessToken, refreshToken, expiresIn, user}` |
| `POST /api/v1/auth/login` | `{email, password}` → 토큰 |
| `POST /api/v1/auth/refresh` | `{refreshToken}` → 새 토큰 (이전 리프레시 토큰은 폐기) |
| `POST /api/v1/auth/logout` | `{refreshToken}` → 204 |
| `GET /api/v1/me` | 내 정보와 내 여행 목록 |
| `POST /api/v1/me/logout-all` | 모든 기기에서 로그아웃 |

- 비밀번호는 scrypt 해시만 저장한다. 8자 이상이어야 한다.
- 액세스 토큰은 HMAC 서명 JWT로 15분 유효하다. 서명 키는 `AUTH_SECRET`(32자 이상)이고 운영에서는 필수다. 개발 모드에서 `AUTH_SECRET`이 없으면 실행할 때마다 임시 키를 만든다. 그래서 서버를 다시 켜면 액세스 토큰은 무효가 되고, 리프레시로 다시 받는다.
- 리프레시 토큰은 30일 유효하고 DB에는 SHA-256 해시만 저장한다. 쓸 때마다 새 토큰으로 바꾸고, 이미 바꾼 토큰이 다시 오면 탈취로 보고 그 사용자의 모든 세션을 끊는다.
- 로그인에 5번 실패하면 15분 동안 잠근다. 잠금 기록은 서버 메모리에 있다. 없는 이메일과 틀린 비밀번호에는 같은 답을 준다.
- 로그인 요청은 토큰을 돌려주므로 Idempotency-Key를 받지 않고, 응답도 저장하지 않는다.
- 개발용 `dev-<userId>` 토큰은 개발 모드에서만 받는다.
- 웹 미리보기용 CORS: `CORS_ORIGINS`(쉼표 구분). 개발 모드 기본값은 localhost다.
- 소셜 로그인(카카오·Apple·Google)은 `auth_identity` 테이블로 연결한다 (아래 ‘소셜 로그인·비밀번호 재설정’).

**앱** (`apps/mobile/src/persist.ts`, `api.ts`)

- 결제 원장과 계정 연결 기록은 바뀔 때마다 기기에 저장한다 (AsyncStorage). 앱을 다시 켜면 그대로 되살린다. 비밀값은 여기 없다.
- 리프레시 토큰은 휴대폰 보안 저장소에만 두고, 액세스 토큰은 메모리에만 둔다. 앱을 켜면 저장된 로그인으로 자동 로그인한다. 오프라인이면 기기 데이터로 계속 쓴다.
- 로그인 화면에서 "로그인 없이 둘러보기"를 고를 수 있다. 내 계정 화면에서 로그아웃과 모든 기기 로그아웃을 할 수 있다.
- 서버 주소는 `EXPO_PUBLIC_API_URL`이고 기본값은 `http://localhost:3000/api/v1`이다.
- 기기 여행 데이터 ↔ 서버 여행 동기화(SyncQueue 연결)는 다음 작업이다.

## 카드 결제 알림·명세서 (연동 1순위, Son 결정 2026-11-29)

**알림 읽기** (`apps/mobile/modules/payment-notifications`, 안드로이드 전용 네이티브 모듈)

- `NotificationListenerService`가 결제처럼 보이는 알림만 고른다. 기준은 금액, 그리고 승인·결제·취소 같은 말이다. 인증번호·광고·청구 안내는 그 자리에서 버린다.
- 사용자가 "읽을 앱"으로 켠 앱의 알림만 앱으로 넘긴다. 아직 고르지 않은 앱은 이름과 횟수만 기록하고 내용은 저장하지 않는다. 카드사 앱 패키지 이름을 미리 정해 두지 않았다. 실제 기기에서 결제 알림을 보낸 앱이 목록에 나타나는 방식이다.
- 앱이 꺼져 있을 때 받은 알림은 기기 안 대기열(최대 200건)에 두고, 앱이 켜지면 가져간 뒤 바로 지운다.
- 분석은 JS 엔진 `SignalParser`가 한다. 알림 원문은 서버로 보내지 않는다.
- 카드 알림 수집 권한을 끄거나 결제 정보를 전체 삭제하면 고른 앱, 후보, 대기열을 모두 지운다.
- iOS, 웹, Expo Go에는 이 모듈이 없다. 대신 "알림 문구 붙여넣기"와 명세서 올리기를 쓴다.
- **아직 실제 안드로이드 기기에서 빌드·실행해 보지 않았다.** 이 환경에는 Android SDK가 없다. 개발 빌드(`npx expo run:android` 또는 EAS)로 확인해야 한다.
- Google Play 출시 때는 알림 접근 권한의 핵심 기능 고지와 동의 화면이 필요하다.

**알림 형식** (`packages/core/src/parser.ts`)

- 카드사 12곳의 이름을 알아본다.
- 통화가 금액 앞에 오든 뒤에 오든 읽는다 (`JPY 3,000`, `3,000.00 JPY`, `¥1,200`, `45,000원`).
- 날짜는 연도 포함, `12/11`, `12월11일` 형식을 읽는다. 1월에 받은 12월 결제 알림은 작년 날짜로 처리한다.
- 누적·잔액 금액을 결제 금액으로 착각하지 않고, 가맹점 이름에서 이름(홍*동)과 카드사 이름을 지운다.
- **테스트 문구는 흔한 모양을 본떠 만든 예시다** (`packages/core/test/notifications.test.ts`). 실제 알림을 모으면 그 문구를 테스트에 추가하고 파서를 고친다.

**명세서** (`packages/core/src/statement.ts`)

- 카드사 이용내역을 CSV(UTF-8·EUC-KR), 엑셀 .xlsx, .xls로 저장된 HTML 표로 받는다.
- 열 이름(이용일자, 가맹점, 현지금액, 원화금액, 수수료, 승인번호 등)을 자동으로 찾는다. 합계 행은 건너뛴다.
- 음수이거나 "취소"로 표시된 행은 환불로 넣는다. 카드 번호는 끝 4자리만 남긴다.
- 명세서 행은 확정 청구 신호가 된다. 같은 결제의 승인 알림이 있으면 그 거래에 합쳐 확정 금액(원화 금액 + 수수료)을 반영하고, 없으면 새 거래로 추가한다.
- 서버 `POST /trips/{id}/statements`도 같은 리더를 쓴다 (`format: csv | xls | html | rows`).
- PDF 명세서는 아직 받지 않는다.

## 예약 메일 전달 (연동 2순위)

**읽기** (`packages/core/src/bookingEmail.ts`)

- 예약 확인 메일에서 사이트, 종류(항공·숙소·투어·교통·렌터카·여행 상품), 상태(결제 완료·현장 결제·취소), 예약 번호, 날짜, 금액을 뽑는다.
- 사이트 25곳을 보낸 주소 도메인으로 알아본다 (아고다, Booking.com, 익스피디아, 트립닷컴, 에어비앤비, 야놀자, 여기어때, 마이리얼트립, 클룩, KKday, 국내 항공사 등). Gmail로 전달한 메일은 본문 속 원래 보낸 주소를 본다.
- 확정 메일의 "무료 취소·취소 규정" 안내를 취소로 보지 않는다. 취소는 제목이나 "취소되었습니다" 같은 문구로만 판단한다.
- 광고·비밀번호 재설정·인증번호 메일은 버린다. 카드번호처럼 긴 숫자는 예약 번호로 쓰지 않고, 제목의 이름·전화번호는 지운다.
- 메일 속 링크는 피싱일 수 있어 쓰지 않는다. "예약 보기" 바로가기는 사이트별 공식 주소 목록만 쓴다.
- 원장에 넣을 때(`TripLedger.applyBooking`): 결제 완료 → 결제, 취소 → 같은 예약의 결제를 취소로, 현장 결제 → 기준 통화로 바꾼 결제 예정 금액. 같은 예약은 `booking:<사이트>:<예약번호>`로 이어지고, 같은 메일을 두 번 넣어도 하나만 남는다.
- **테스트 메일은 흔한 모양을 본떠 만든 예시다** (`packages/core/test/bookingEmail.test.ts`). 실제 메일을 모으면 추가한다.

**전달 주소** (서버 `apps/server/src/app.ts`, 표 `inbound_address`, `inbox_item`)

- 사용자마다 `t-<무작위 20자>@<INBOUND_EMAIL_DOMAIN>` 주소를 준다. 새 주소로 바꾸거나 끌 수 있고, 바꾸면 이전 주소로 온 메일은 버린다.
- 메일 수신 서비스(Cloudflare Email Routing + Worker, Amazon SES, Mailgun 등)가 메일을 `POST /api/v1/inbound/email`로 넘긴다. 헤더 `X-Inbound-Secret`이 `INBOUND_EMAIL_SECRET`과 같아야 한다. 본문 형식: `{ to, from, subject, text?, html?, receivedAt? }`. 비밀값이 없으면 이 입구는 404다.
- 없는 주소나 예약이 아닌 메일도 202로 답한다 (주소가 있는지 알려 주지 않으려고). 예약 메일 수집 권한을 끈 사용자에게 온 메일은 읽지 않는다.
- 저장하는 것은 읽어 낸 값뿐이다. 메일 본문·첨부는 저장하지 않는다. 사용자별 최근 100건만 남는다.
- 받은 예약은 바로 원장에 들어가지 않는다. 주소를 아는 누군가 보낸 메일이 섞일 수 있어서, 앱에서 사용자가 "추가"를 눌러야 들어간다.
- Gmail 자동 전달을 켜면 Gmail이 확인 메일을 보낸다. 그 안의 확인 코드만 꺼내 받은편지함에 보여 준다.
- API: `GET /me/inbox`, `POST /me/inbox/address`, `DELETE /me/inbox/address`, `DELETE /me/inbox/{id}`.
- **실제 메일 수신 서비스는 아직 붙이지 않았다.** 도메인을 정하고 MX 레코드와 수신 서비스를 설정한 뒤 웹훅을 연결해야 한다.

**앱** (`apps/mobile/src/screens/BookingInboxScreen.tsx`, 더보기 → 예약 메일 전달)

- 로그인하면 주소 만들기·복사·바꾸기, 받은 예약 보기·추가·버리기를 할 수 있다.
- 로그인 없이도 메일 제목·본문을 붙여넣으면 휴대폰 안에서 읽어 추가한다.
- 취소된 예약에는 "환불은 앱이 하지 않으니 사이트에서 직접 신청"이라고 안내한다.

## 여행 만들기·여러 여행 (앱 기능 완성 1단계, Son 결정 2026-11-29: 실제 연동은 나중에 한꺼번에)

- `packages/core/src/tripSetup.ts`: 여행지 24곳(통화, 대표 도시 시간대), `buildTrip`(이름 자동, 동행자, 비상금 10%, 카테고리 예산 기본 비율, 하루 기본 예산), `tripPhase`(출발 전·여행 중·다녀옴), 예시 환율 `sampleFxRates`.
- 예시 환율은 실제 환율 연동 전까지 쓰는 값이다. 명세서·금융 데이터의 확정 금액이 들어오면 그 값이 우선한다.
- `TripLedger`: `updateTrip`, `addMember`·`renameMember`·`removeMember`(결제·나눠 낸 기록이 있으면 못 뺌), `addItineraryItem`·`updateItineraryItem`·`removeItineraryItem`.
- 앱: 여행이 없으면 첫 화면(새 여행 만들기 / 체험용 도쿄 여행). 홈 오른쪽 위 ‘내 여행’에서 여행을 바꾸거나 만들고 지운다. 더보기에 ‘여행 정보’(이름·날짜·동행자)와 ‘일정’(날짜별 일정·예상 비용·대체안·꼭 할 일정·이미 냄).
- 기기 저장 형식 v2: 여행별 원장을 함께 저장한다. 예전 형식(여행 하나)은 처음 켤 때 v2로 옮긴다. 계정 연결 기록은 여행이 아니라 사용자 것이라 여행을 바꿔도 그대로다.
- 체험용 도쿄 여행은 시계가 여행 2일차에 고정돼 있다. 직접 만든 여행은 실제 시각을 쓴다.

## 여행 공유·동행자 초대 (앱 기능 완성 2단계)

- 서버가 공유 여행의 원본이다. `GET /trips/:id/state`(ETag=version, 바뀐 게 없으면 304), `PUT /trips/:id/state`(If-Match: version, 어긋나면 409와 서버 상태).
- 휴대폰 원장에서 나는 항상 'me'이고 서버에서는 실제 사용자 id다. `packages/core/src/tripShare.ts`의 `toServerState`·`toDeviceState`가 올리고 받을 때 바꾼다. 휴대폰의 수집 권한 설정은 서버 것으로 덮지 않는다.
- 충돌(409): 서버 상태를 받고, 마지막으로 맞춘 뒤 휴대폰에 들어온 결제 신호(outbox)만 `rebaseOnServer`로 다시 넣어 올린다. 결제 신호는 중복이 하나로 합쳐져 안전하다. 예산·일정 같은 다른 변경은 서버 것이 이기고, 사용자에게 알린다.
- 동기화 시점: 바뀌고 2초 뒤, 15초마다, 앱을 다시 열 때. 서버에 닿지 않으면 휴대폰에서 계속 쓰고 '오프라인'으로 표시한다.
- 초대 코드: 8자(0·O·1·I 제외), 7일, 한 번만. `POST /trips/:id/invites`, `GET /invites/:code`(미리 보기), `POST /invites/:code/accept`. 이름만 적어 둔 동행자 자리로 초대하면 참여할 때 그 자리의 기록을 이어받는다(서버가 자리 id를 참여자 id로 바꾼다).
- 서버는 참여한 사용자(`joined`)를 따로 기억해, 예전 상태가 올라와도 참여자가 빠지지 않는다. 올리는 사람은 여행 멤버여야 한다. 비밀번호·토큰 같은 필드가 들어 있으면 받지 않는다.
- 앱: 동행·정산 화면 위 ‘동행자와 공유’ 카드(공유 시작, 동행자별 초대 코드, 동기화 상태, 지금 맞추기). 내 여행·첫 화면에 ‘초대 코드로 참여’와 ‘다른 휴대폰의 공유 여행 받기’.
- 예시 여행은 공유하지 않는다.

## 소셜 로그인·비밀번호 재설정 (앱 기능 완성 3단계)

- `POST /auth/social {provider, token}`: 카카오·Apple·Google. 서버가 제공자 토큰을 `SocialVerifier`로 확인해 제공자 사용자 번호로 계정을 찾고, 없으면 가입시킨다(201). 제공자 토큰은 저장하지 않는다.
- 실제 제공자 확인(카카오 사용자 정보 API, Apple·Google ID 토큰 JWKS 확인)과 앱 SDK는 연동 단계에서 붙인다. 지금은 개발 모드에서만 `MockSocialVerifier`(토큰 `mock:<base64url JSON>`)를 쓴다. 운영 모드에서는 테스트용 확인기를 쓸 수 없고, 확인기가 없으면 501 ‘준비 중’.
- 앱 개발 빌드(또는 `EXPO_PUBLIC_SOCIAL_MOCK=1`)는 제공자마다 기기에 무작위 테스트 번호를 하나 만들어 계속 쓴다. 웹 미리보기에서 이 값을 바꿨으면 `expo export --clear`로 다시 만든다.
- 같은 이메일의 기존 계정과 자동으로 합치지 않는다(409 `link_required`). 제공자가 확인하지 않은 이메일은 계정 찾기에 쓰지 않는다. 연결은 로그인한 뒤 계정 화면에서(`POST /me/identities`, `DELETE /me/identities/:provider`). 로그인할 방법이 하나도 안 남으면 끊지 못한다.
- 소셜로만 가입하면 이메일·비밀번호가 없을 수 있다(마이그레이션 3: `app_user.email`, `password_hash` NULL 허용).
- 비밀번호 재설정: `POST /auth/password/forgot`(가입 여부와 상관없이 202, 같은 이메일 1분에 한 번) → 6자리 코드 메일 → `POST /auth/password/reset`. 코드 15분, 5번 틀리면 무효, SHA-256 해시만 저장(`account_recovery`). 재설정하면 모든 기기 로그아웃 후 이 기기로 로그인.
- `POST /auth/password/change`: 지금 비밀번호 확인 후 변경(소셜 가입자는 확인된 이메일이 있으면 처음 설정). 새 토큰을 돌려주므로 멱등성 저장소에 남지 않는 /auth/ 아래에 둔다.
- 실제 메일 발송은 연동 단계. 개발 모드는 `DevMailer`가 메모리에 모으고 서버 로그에 남기며 `GET /auth/dev/mail?to=`로 볼 수 있다(운영에는 없음). 운영에서 메일러가 없으면 재설정은 503.

## 결제 나누기·날짜별 예산·영수증 사진 (앱 기능 완성 4단계)

- 잘못 합쳐진 결제 나누기: `TripLedger.mergedParts(id)`·`splitMerged(id, signalId)`. 자동으로 합쳐진 결제 신호(승인·결제·임시 승인·보증금)는 같은 금액·날짜·가맹점의 새 거래로 떼고, 사용자가 직접 합친 거래는 되살린다. 처음 거래를 만든 신호와 청구 확정·취소·환불 신호는 나누지 않는다. 결제 원문은 저장하지 않으므로 떼어 낸 거래는 합쳐진 거래 값을 쓴다. 영수증을 떼면 품목도 따라간다. 예약·일정 연결은 원래 거래에만 남긴다. 서버: `GET /transactions/:id/merged-parts`, `POST /transactions/:id/split {signalId}`. 앱: 거래 상세의 ‘하나로 합쳐진 결제 → 따로 나누기’.
- 날짜별 예산 달력: `TripLedger.dailyPlan()`(하루 예산, 쓴 돈, 아직 안 낸 일정 예상 비용, 80%·초과 표시)과 `setDailyBudget(date, amount | null)`(null이면 기본값으로). 앱: 예산 설정 화면 아래 달력, 날짜를 눌러 그날 예산을 따로 정한다.
- 영수증 사진: 직접 추가 화면에서 찍거나 골라 붙이면 영수증 결제(source receipt)로 넣는다. 카드 결제 알림과 같은 결제면 자동으로 합쳐지고, 잘못 합쳐졌으면 위의 나누기로 뗀다. 사진은 이 휴대폰에만 저장하고(앱 문서 폴더, 웹 미리보기는 기기 저장소) 원장에는 `receipt-photo:<id>` 참조만 남아 동행자와 공유해도 서버에 가지 않는다. 원장이 더 이상 가리키지 않는 사진은 앱을 켤 때 지운다(되살리지 못한 여행이 있으면 지우지 않음).
- 사진 속 글자 자동 읽기(OCR)는 연동 단계에서 휴대폰 안에서 도는 엔진으로 붙인다. 지금은 사진을 보며 금액·가게·품목을 직접 적는다.
- 카메라·사진 권한 안내 문구는 `app.json`의 expo-image-picker 설정에 있다.

## 휴대폰 테스트 (안드로이드 테스트 앱 + 테스트 서버)

- 테스트 서버: `render.yaml`(Render 무료 웹 서비스 + PostgreSQL). `NODE_ENV=production`이라 개발용 `dev-` 토큰·개발용 메일함은 닫혀 있고, `TEST_SERVER=1`로 테스트용 소셜 로그인만 연다. 실제 출시 서버에서는 `TEST_SERVER`를 켜지 않는다. 재설정 메일은 메일 발송 연동 전이라 ‘준비 중’(503).
- 테스트 앱: GitHub Actions ‘Android test app’을 수동 실행하면(서버 주소 입력 또는 저장소 변수 `TEST_API_URL`) `expo prebuild` → `gradlew assembleRelease`로 APK를 만들어 GitHub Release(사전 출시)에 올린다. 디버그 키로 서명한 테스트용이라 스토어에 올릴 수 없다. 알림 접근을 요청하는 앱은 Play 프로텍트(사기 방지)가 스토어 밖 설치를 막으므로, 테스트 앱은 기본으로 카드 결제 알림 읽기를 빼고 만든다(`notification_reading` 입력으로 켤 수 있음). 이 기능은 Play 스토어 내부 테스트 트랙으로 시험한다. 작업 브랜치에 올리면 만들어지는지만 확인한다.
- 웹 미리보기(로그인 없이 둘러보기만): 웹으로 내보낸 앱을 한 파일로 묶어 Claude 미리보기 페이지로 올렸다.

## 도시·경유지, 개인/전체 예산, 홈 일정 (Son 요청 2026-11-30)

- **나라 → 도시**: 여행지마다 고를 수 있는 도시 목록(`Destination.cities`)이 있고, 목록에 없는 도시는 직접 입력한다. 도시 시간대가 나라 대표와 다르면(예: 토론토, 퍼스) 도시 값을 쓴다.
- **경유지**: `Trip.stops`에 들르는 도시 순서와 도시별 박 수가 들어간다. 마지막 도시는 남은 밤 전부, 그 앞 도시는 1박 이상. 나라를 넘는 경유지(파리 → 로마 → 런던)도 되고, 방문 통화는 도시들의 나라에서 모은다. 날짜 계산 시간대는 첫 도시 기준 (도시별 시간대 전환은 아직 안 함).
- **경유지 일정 뼈대**: 여행을 만들면 첫 도시 도착·체크인, 도시를 옮기는 날 "A → B 이동"·체크인, 마지막 날 귀국이 0원 일정으로 들어간다. 일정 화면은 일차마다 머무는 도시(이동하는 날은 "A → B")를 보여 준다.
- **여행 기간을 줄이면** 경유지를 다시 배치하고 자리가 없는 뒤쪽 도시는 뺀다. 여행 정보 고치기에서 도시를 추가·삭제·순서 변경할 수 있다.
- **일정에 시간·장소·이동 수단**: `ItineraryItem.time`('HH:MM'), `place`, `transport`. `ledger.timeline()`이 날짜 → 시간 순(시간 없는 일정은 그날 맨 뒤)으로 정렬한다.
- **'일정' 탭**: 도시 경로(도쿄 3박 → 교토 1박 …)와 일차별로 몇 시에, 무엇을, 어디서, 어떻게 가는지, 예상 비용·낸 돈을 보여 준다. 일정을 누르면 그 자리에서 고치고, 일차마다 '+ N일차에 추가'가 있다. (처음엔 홈 카드였으나 아래 홈 개편으로 일정 탭으로 옮김)
- **개인 예산 / 전체 예산**: 여행 만들기·예산 설정에서 고른다. 전체 예산(일행 합계)이면 인원수로 나눠(원 단위 내림) 내 몫을 정하고, 앱의 남은 돈·카테고리 예산은 계속 내 몫 기준이다. 입력 방식은 `TripBudget.entry {mode, amount, members}`에 남긴다.
- 새 필드는 모두 선택 값이라 예전 여행·서버 저장 형식은 그대로다 (상태 JSON에 같이 실린다).

## 홈 개편: 안내·추천, 일정·예산은 탭으로 (Son 요청 2026-11-30)

- 아래 탭: 홈 · 일정 · 예산 · 내역 · 정산 · 더보기. 예전 홈(자유 사용 가능 예산, 예상 최종 비용, 오늘 예산, 카테고리별)은 '예산' 탭, 날짜·시간 순 일정은 '일정' 탭. 결제 직접 추가는 예산·내역 탭 오른쪽 위 '+ 추가'와 더보기에서 연다.
- 홈: 지금 여행 요약(일차·도시, 자유 사용 가능 예산, 다음 일정), 'Travel One 이렇게 써요' 5단계 안내(한 일은 ✓), 기능 소개 카드, '추천 여행·숙소'.
- 추천(`packages/core/src/recommendations.ts`): 광고·제휴 상품이 들어올 자리. 지금은 예시 상품(`SAMPLE_OFFERS`)이고 화면에 '광고'로 표시한다. 같은 도시 → 같은 나라 → 다른 여행지 아이디어 순으로 고른다. 실제 광고는 `RecommendationProvider`로 붙인다.
- 추천은 여행지(나라·도시)만 보고 휴대폰 안에서 고른다. 결제 내역·동행자 등 개인 정보는 광고 쪽에 보내지 않는다. 예약·결제는 하지 않고 상품 사이트로 안내만 한다(지금은 '준비 중'). 숙소·체험은 '일정에 넣기'로 그 도시 날짜에 예상 비용과 함께 넣을 수 있다(필수 지출 아님).

## 여행 계획하기: 항공 → 호텔 → 코스 (Son 요청 2026-12-01)

예산·희망 날짜·나라·도시·인원만 넣으면 앱이 항공편부터 찾고, 사용자는 고르기만 한다. 도시별 일정도 사용자가 하나하나 짜는 게 아니라 앱이 짜 준 코스 중에서 고른다 (Son, 2026-12-01).

- 엔진: `packages/core/src/autoPlan.ts` (예시 데이터 `autoPlanData.ts`), 테스트 `packages/core/test/autoPlan.test.ts`
- 화면: `apps/mobile/src/screens/AutoPlanScreen.tsx` (입력 → 1. 항공편 → 2. 호텔 → 3. 코스). 홈의 '여행 계획하기', 내 여행의 '여행 계획하기', 지금 여행 안내 2단계 '도시별 일정 고르기', 일정 탭의 '여행 계획하기로 코스 받기'에서 들어간다.
- **항공편** `searchFlights`: 왕복 후보를 가격(60%)과 현지에서 보낼 수 있는 시간(40%)으로 추천순 정렬하고 추천·최저가·최단 시간을 표시. 예산 대비 비율도 보여 준다.
- **호텔** `searchHotels`: 고른 항공편의 도착일~귀국일, 2명당 1실. 항공권을 뺀 남은 예산의 50% 안이면 '예산 안'. 예산 안 → 평점·중심가 거리 순.
- **코스** `buildCourses`: 테마 3개(대표 명소 / 맛집·시장 / 여유·가성비). 날마다 쓸 수 있는 시간은 항공편에 맞춘다 (도착 + 입국 40분 + 공항 이동 + 체크인 30분 이후, 귀국편 2시간 전 + 공항 이동 시간 전까지). 아직 안 간 곳 중 점수가 높은 곳을 먼저 잡고 시간이 되는 만큼 근처 장소를 붙인 뒤, 호텔에서 출발해 돌아오는 순서를 최근접 이웃 + 2-opt로 최적화한다. 야경·야시장은 저녁으로 보낸다. 점심(11:30~)·저녁(17:30~)·간식(맛집 코스)은 지금 위치와 다음 장소 사이 맛집 중 테마에 맞는 곳(평점·가격)으로 넣는다. 이동은 1.2km 이하 도보, 20km 이하 대중교통, 그 이상 택시로 추정 (직선 거리 × 1.3).
- **추가 정보**: 장소마다 운영 시간·팁·평점·1인 비용, 코스마다 맛집 모아 보기와 교통 패스·공항 이동·날씨·전압·팁 문화·긴급 번호·현지 말.
- **고르면**: 항공·체크인·코스 장소·식사·귀국이 시간 순 일정(1인 비용)으로 들어간다. 새 여행이면 인원수만큼 동행자 자리와 '전체 예산'으로 여행을 만들고, 지금 여행이면 이미 낸 일정·고정한 일정만 두고 나머지를 바꾼다. 예약은 앱이 하지 않는다.
- **예시 데이터**: 실제 장소로 준비한 도시는 오사카·도쿄·후쿠오카·다낭·방콕·타이베이·파리. 나머지 도시는 이름만 있는 가상 장소로 코스를 만든다. 항공·호텔 가격은 같은 입력이면 같은 값이 나오는 예시 값이다.
- **실제 연동 (키 필요)**: `FlightSearchProvider`·`HotelSearchProvider`·`PlaceSearchProvider`만 바꾸면 된다. 키는 앱에 넣지 않고 서버 쪽 Provider에서 쓴다.
  - 항공편·호텔: Amadeus Self-Service API (`AMADEUS_CLIENT_ID`, `AMADEUS_CLIENT_SECRET`; Flight Offers Search, Hotel List + Hotel Search) 또는 Duffel·Skyscanner 제휴
  - 관광지·맛집: Google Places API (`GOOGLE_MAPS_API_KEY`; 평점·영업시간·좌표). 국내는 카카오 로컬 API (`KAKAO_REST_API_KEY`)도 가능
  - 실제 이동 시간이 필요하면 Google Routes API (같은 키)
- **장소 상세** (Son 요청 2026-12-01, `apps/mobile/src/ui/PlaceDetail.tsx`): 코스의 장소·맛집을 누르면 사진 자리(거리뷰 열기), 주소·운영 시간·연락처·이메일, 대표 메뉴, 그날 동선 지도(좌표 비율 그대로 그린 미니 지도, 키 없음), 앞 장소 → 이 장소 가는 방법과 길찾기(다음 장소 길찾기 포함)를 보여 준다. 여행 정보 항목도 눌러서 자세한 설명과 링크(공항 → 호텔 길찾기, 교통 패스·날씨 검색, 영사콜센터 전화)를 연다. 지도·거리뷰·길찾기는 키 없이 열리는 Google 지도 URL(`mapUrl`·`streetViewUrl`·`directionsUrl`).
  - 지금 예시 데이터에는 동네 수준의 대략적인 주소와 대표 메뉴(예시 가격)만 있다. **연락처·이메일·가게 사진·정확한 주소는 지어내지 않고** '장소 API 연결 후 표시'로 둔다. Google Places API(Place Details: `formattedAddress`, `nationalPhoneNumber`, `websiteUri`, `photos`)를 붙이면 `Place.phone`·`website`·`photoUrl`·`address`가 채워져 화면에 바로 나온다. 이메일은 Places API에도 없어 가게 웹사이트에서만 얻을 수 있다.
- 아직: 여러 도시를 도는 여행은 한 도시씩만 추천한다 (지금 여행에 적용하면 고른 도시 하나로 바뀐다). 요일별 휴무·실시간 영업 여부는 실제 장소 API가 붙어야 반영된다.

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
| 카드 결제 알림 | `src/screens/CardAlertsScreen.tsx` |
| 명세서 올리기 | `src/screens/StatementImportScreen.tsx` |
| 로그인 · 내 계정 | `src/screens/LoginScreen.tsx`, `src/screens/AccountScreen.tsx` |

- 탭: 홈(S-01) · 내역(S-03) · 추가(S-05) · 정산(S-09) · 더보기. 나머지는 스택 화면.
- 상태: `src/store.tsx`가 `TripLedger`를 기기 안에 들고, `ledger.subscribe`로 화면을 다시 그린다. 서버 동기화(`SyncQueue`)와 로컬 암호화 저장은 1단계.
- 자동 등록 알림(토스트)은 5초 뒤 사라지고, 누르면 거래 상세로 간다. 삭제는 같은 토스트의 ‘되돌리기’로 취소.
- 계정 연결의 비밀값은 `expo-secure-store`(Keychain/Keystore, 이 기기에서만, 잠금 해제 시에만)로 저장. 웹 미리보기는 메모리 저장소.
- 공식 로그인(OAuth)은 미리보기에서 가상 토큰으로 연결한다. 실제 PKCE 로그인 화면 연결은 제휴 확정 후.
- 웹 미리보기에서 OS 수집 가능 여부는 안드로이드 기준으로 보여준다.

## 아직 안 한 것 (1단계 이후)

- 실제 제휴 사이트 커넥터, OAuth 콜백 처리와 토큰 갱신, 연결된 계정으로 예약 자동 불러오기.
- 서버가 사용자 대신 사이트에 접속해야 하는 기능(백그라운드 동기화)이 필요해지면 서버 쪽 토큰 보관(KMS 암호화) 여부를 따로 결정.

- 저장: PostgreSQL 연결됨. Redis(로그인 잠금·멱등성 캐시 공유), DB 저장 데이터 암호화, 백업 정책은 남음.
- 로그인: 이메일 로그인 연결됨. 소셜 로그인(카카오·애플·구글), 비밀번호 재설정 메일, 이메일 인증은 남음.
- 앱 ↔ 서버 여행 동기화, 동행자 초대(이메일로 여행에 추가).
- 동행자 동기화는 변경 피드(`GET /trips/{id}/changes?since=`) 폴링. WebSocket/푸시는 1단계.
- PDF 내보내기는 인쇄용 HTML을 돌려준다 (`x-pdf-pending: true`). PDF 렌더러와 명세서 PDF 가져오기는 1단계.
- 잘못된 자동 병합 분리(`POST /transactions/{id}/split`) 미구현.
- 지갑 잔액 맞추기 경로는 지갑 id가 여행 안에서만 유일해서 `/trips/{tripId}/wallets/{walletId}/adjust`로 바꿨다.
- 예약 메일 수신 서비스(도메인·MX·웹훅) 실제 연결.
- 안드로이드 알림 모듈 실제 기기 확인. iOS 공유 확장(Share Extension)으로 알림·문자 문구 보내기.
- 앱: 영수증 촬영(OCR), 일자별 예산 달력, 기기 저장 앱 자체 암호화(키는 보안 저장소).
- v0.1·v0.2 요구사항 통합 (문서 대기 중).

## 홈 화면 개편: 영상·배경음 + 여행 계획하기 · 내 일정 관리 · 내 갤러리 (Son 요청 2026-12-01)

- 홈(`apps/mobile/src/screens/LandingScreen.tsx`): 눈 내리는 삿포로 영상(expo-video, 소리 없음, 반복)과 따뜻한 피아노 배경음(expo-audio, 반복)을 깔고 그 위에 세 버튼을 띄운다. 홈이 안 보이면 영상·음악을 멈춘다. 배경음은 오른쪽 위에서 켜고 끄며 이 기기에 기억한다. 웹은 브라우저 정책상 처음 누를 때 소리가 나기 시작한다.
  - 영상·음악은 Wikimedia Commons의 자유 라이선스 파일이다 (출처는 `apps/mobile/assets/media/CREDITS.md`, 홈 아래에도 표시). 이 개발 환경에서는 외부 사이트에 직접 접속할 수 없어 GitHub Actions(`.github/workflows/fetch-media.yml`, `media/fetch.py`)로 찾고 받아 줄였다. 다른 영상으로 바꾸려면 `media/request.json`의 fetch를 고쳐 올리면 된다.
  - 예전 홈(지금 여행 한눈에)은 '지금 여행' 화면(`TripHome`)으로 옮겼다. 홈의 '지금 여행: …'과 내 일정 관리의 '예산·결제 보기'에서 들어간다.
- 여행 계획하기: 예전 '앱이 여행 짜 주기'. 홈 첫 버튼이고 이름을 모두 '여행 계획하기'로 바꿨다. 직접 만들기·예시 여행·초대 코드는 홈 아래 작은 버튼으로.
- 내 일정 관리(`MyTripsScreen.tsx`): 다가오는 일정(D-day, 누르면 날짜별 전체 일정, 일정 고치기·예산 보기) | 지나간 추억.
- 지나간 추억(`memories.tsx`, `PastTripScreen.tsx`, core `tripHistory.ts`):
  - 여행 날짜가 지나면 그때 남아 있던 일정을 기록(TripRecord)으로 굳힌다. 고칠 수 없고 지우기만 된다 (지우면 그 여행의 결제 기록·추억도 같이 지워지고 다시 만들지 않는다).
  - '여행 계획하기'로 만든 여행은 앱이 짜 준 일정(planned)도 같이 남겨, 유저가 뺀 곳·넣은 곳을 안다.
  - `learnPreferences(records)`: 하루 평균 일정 수, 먹거리 비중, 뺀 곳·넣은 곳 → 다음 `suggestCourses(..., history)`가 취향에 맞는 테마(여유롭게/먹거리/명소)를 맨 앞에 두고 이유를 붙이며, 지난번에 뺀 장소는 넣지 않는다.
  - Memory: 글 + 사진·동영상 여러 개. 파일은 이 휴대폰 앱 폴더 `memories/`에만 둔다 (웹 미리보기는 기기 저장소, 큰 파일은 그 세션에만).
  - 지금 기록은 이 기기에만 있다. 서버 DB(PostgreSQL)에 올려 여러 기기·여러 사람 기록으로 추천을 고도화하는 것은 다음 단계.
- 내 갤러리(`GalleryScreen.tsx`): Memory에 올린 사진·동영상을 여행별로 모아 보고, 누르면 크게 본다 (이전·다음, 동영상 재생).
- 뒤로 가기: 모든 화면 위 왼쪽에 '‹ 뒤로' 버튼(기본 화살표 대신, 안드로이드·iOS·웹 같은 모양). 탭 화면은 이전에 보던 탭 → 홈. 휴대폰 뒤로 버튼·브라우저 뒤로도 같다 (`backNav.ts`).
- 사용법(`ui/Coach.tsx`, `ui/coachSteps.ts`): 화면마다 처음 들어가면 한 번, 그 뒤로는 오른쪽 위 ? 로. 나머지를 반투명 어둡게 덮고 설명할 곳을 노란 테두리로 강조하고 화살표로 가리킨다. 더보기 → '사용법 처음부터 다시 보기'로 다시 켠다. 화면 이름별 문구는 coachSteps.ts, 강조할 곳은 `<CoachSpot id>`.
