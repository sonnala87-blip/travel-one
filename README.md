# Travel One

AI 통합 여행 앱. 이 저장소는 **v0.3 실시간 여행 경비 및 결제 자동 인식 시스템**의 0단계(도메인 엔진)부터 시작한다.

- 설계: [`docs/design-v0.3.md`](docs/design-v0.3.md) (PRD, TDD, ERD, REST API, 알고리즘, 보안, 테스트, 로드맵)
- 구현 노트: [`docs/implementation-notes.md`](docs/implementation-notes.md) (코드 위치, 이번에 정한 규칙, 남은 일)

실제 금융 데이터와는 연결되어 있지 않다. 모든 결제는 가상 이벤트로 검증하며, 실제 연동은 OS 정책과 공식 제휴 검증 후 진행한다.

## 구조

```
packages/core   @travel-one/core   플랫폼 독립 결제 엔진 (앱·서버 공용, TypeScript)
apps/server     @travel-one/server REST API /api/v1 (Fastify, PostgreSQL 저장, 이메일 로그인)
apps/mobile     @travel-one/mobile 앱 화면 (React Native + Expo, 웹 미리보기 지원)
docs/                              설계 문서와 구현 노트
```

앱은 React Native + TypeScript(Expo SDK 54)로 만들고 `@travel-one/core`를 그대로 쓴다. 화면 S-01~S-12와 결제 시뮬레이터가 들어 있고, 결제 원장은 기기 안에서 돈다(오프라인 우선). OS별 수집(Android 알림, iOS 공유 확장 등)은 네이티브 모듈이 `PaymentSourceAdapter`를 구현한다.

## 여행 계획하기

예산·날짜·나라·도시·인원을 넣으면 항공편 → 호텔 → 맛집이 들어간 최적 경로 코스(여러 개)를 차례로 보여 주고, 사용자는 고르기만 한다 (`packages/core/src/autoPlan.ts`, `apps/mobile/src/screens/AutoPlanScreen.tsx`). 지금은 예시 데이터이고, 실제 연동에 필요한 API 키는 구현 노트의 '여행 계획하기'에 정리했다.

## 처리 흐름

```
PaymentSourceAdapter → SignalParser → PiiRedactor → TripLedger.ingest
   (알림·영수증·이메일·명세서·수동)        (민감정보 제거)   ├ 동일 신호 재수신 버림 (fingerprint)
                                                         ├ 외부 거래 ID / 중복 점수로 병합 (≥0.85 자동, 0.60~0.85 확인 요청)
                                                         ├ 상태 전이 (승인 → 확정 → 환불 / 취소 / 해제)
                                                         └ transaction.changed → BudgetForecastEngine → ItineraryReplanner 제안
```

예산 계산 (거래마다 유효 금액은 하나만):

- 실제 지출 = 확정 지출 + 미확정 유효 승인 − 환불
- 잔여 예산 = 전체 예산 − 실제 지출
- 자유 사용 가능 예산 = 잔여 예산 − 확정 결제 예정 − 향후 필수 예상 − 비상금
- 환전·현금 인출·교통카드 충전은 자산 이동, 보증금·임시 승인은 '보류 중', 공동 경비는 본인 분담액만

## 실행

Node 20 이상.

```bash
npm install
npm test            # 필수 테스트 16개 포함 전체 테스트
npm run typecheck
npm run simulate    # 도쿄 여행 가상 결제 시나리오를 터미널에서 재생
npm run dev:server  # http://127.0.0.1:3000/api/v1 (DB 설치 없이 내장 PostgreSQL로 ./apps/server/.data/pg에 저장)
npm run dev:mobile  # 엔진 빌드 후 앱 웹 미리보기 (Expo)
npm run typecheck:mobile
```

실제 PostgreSQL로 돌리려면 `docker compose up -d` 후 `DATABASE_URL=postgres://travelone:travelone@localhost:5432/travelone npm run dev:server`. 운영(`NODE_ENV=production`)에서는 `DATABASE_URL`과 `AUTH_SECRET`(32자 이상)이 필수다. 자세한 내용은 구현 노트의 '데이터 저장·로그인'.

예약 메일 전달 주소를 쓰려면 `INBOUND_EMAIL_DOMAIN`(전달 주소 도메인)과 `INBOUND_EMAIL_SECRET`(메일 수신 서비스 웹훅 비밀값)을 넣고, 수신 서비스가 메일을 `POST /api/v1/inbound/email`로 넘기게 한다. 자세한 내용은 구현 노트의 '예약 메일 전달'.

여행 계획(항공 → 호텔 → 코스)과 이동 안내를 실제 데이터로 테스트하려면 서버에 `SERPAPI_KEY`(serpapi.com 무료 가입, 월 250번) 하나만 넣는다. 구글 항공권·호텔·지도(관광지·맛집·카페·대중교통) 검색 결과가 나온다. 테스트용이고, 정식 출시 때는 제휴 API로 바꾼다. 자세한 내용은 구현 노트의 '실제 검색'.

일정의 이동 상세 안내(타는 곳·노선·방면·요금·대안)를 실제 경로로 보여 주려면 서버에 `GOOGLE_MAPS_API_KEY`(Google Cloud에서 Routes API를 켠 키)를 넣는다. 없으면 앱은 예시(도쿄·오사카) / 추정 경로를 그렇다고 밝히고 보여 준다.

휴대폰에서 보려면 `cd apps/mobile && npx expo start` 후 Expo Go로 QR을 찍는다. 앱은 엔진의 빌드 결과(`packages/core/dist`)를 쓰므로 엔진을 바꾸면 `npm run build`를 먼저 한다.

API 호출 예. 로그인은 `POST /api/v1/auth/signup`·`/auth/login`으로 토큰을 받는다. 개발 모드에서는 `dev-<userId>` 토큰도 받는다:

```bash
curl -X POST localhost:3000/api/v1/trips/tokyo/signals \
  -H 'Authorization: Bearer dev-me' -H 'Idempotency-Key: 1' -H 'Content-Type: application/json' \
  -d '{"signals":[{"source":"notification","kind":"auth","externalTransactionId":"A-1","merchantName":"로손","amount":3000,"currency":"JPY","maskedCard":"1234","occurredAt":"2026-12-11T12:00:00+09:00"}]}'
```

(여행은 먼저 `POST /api/v1/trips`로 만든다. 본문 예시는 `apps/server/test/api.test.ts`의 `setup()` 참조.)

## 규칙

- 금액은 통화별 최소 단위 정수 (JPY·KRW 0자리, USD 2자리).
- 전체 카드번호, CVC, 카드 비밀번호는 어떤 경로로도 받지 않는다. 카드는 끝 4자리만.
- 사용자 수정값은 `override`에만 저장하고 원본 거래 정보는 보존한다.
- 쓰기 요청은 `Idempotency-Key` 필수, 수정·삭제는 `If-Match: <version>`.
- 환불은 앱이 처리하지 않는다. 해당 사이트의 환불 페이지로 이동만 안내하고, 들어온 환불은 카드 알림·명세서로 감지해 반영한다.
- 사이트 계정 연결은 OAuth > API 토큰 > (기기에만 저장하는) 아이디·비밀번호 순. 카드사·은행도 공식 연동(마이데이터 등)을 먼저 쓰고, 공식 연동이 없을 때만 사용자 동의 후 기기에 저장한다.
