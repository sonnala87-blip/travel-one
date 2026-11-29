# Travel One v0.3 통합 설계 문서

> 원본은 Claude Docs의 "Travel One v0.3 통합 설계 문서"이며, 이 파일은 2026-11-29 시점 사본입니다. 코드와 다른 점은 `docs/implementation-notes.md`에 정리합니다.

Nov 28, 2026 · @Son

## 0. 문서 개요

v0.3은 여행 예산을 기준으로 실제 결제를 자동 인식해 경비에 반영하고, 남은 예산에 맞춰 일정을 재설계하는 기능을 추가한다. 이 문서는 v0.3 요구사항만으로 먼저 작성했으며, v0.1·v0.2 문서를 받는 대로 **\[v0.1/v0.2 반영 대기\]** 표시 자리에 통합한다.

초기 프로토타입: [Travel One 결제 시뮬레이터](https://claude.ai/artifact/Ce4kqMavr6TWKKVrdS43Wu). 7절 알고리즘을 그대로 구현했고, 9절 필수 테스트 중 서버가 필요한 T-13을 뺀 15개와 추가 2개를 페이지 안에서 자동 재생해 모두 통과한다.

| 구분 | 상태 | 비고 |
| --- | --- | --- |
| v0.1 요구사항 | 미수령 | \[v0.1/v0.2 반영 대기\] 기본 여행/일정 기능으로 가정 |
| v0.2 요구사항 | 미수령 | \[v0.1/v0.2 반영 대기\] AI 일정 생성 기능으로 가정 |
| v0.3 요구사항 | 반영 완료 | 결제 자동 인식, 예산, 일정 재설계 |

**용어 정의**

- **거래(Transaction)**: 결제·환불·자산 이동 등 금액이 움직인 단일 사건. 여러 출처의 신호가 하나의 거래로 병합된다.
- **신호(PaymentSignal)**: 카드 알림, 문자, 이메일, 영수증, 명세서 한 줄 등 거래를 암시하는 원시 입력.
- **기준 통화(Base Currency)**: 여행 예산을 설정한 통화. 모든 합계는 기준 통화로 계산한다.
- **자산 이동**: 환전, 현금 인출, 교통카드 충전처럼 지갑 사이에서 돈이 옮겨갈 뿐 지출이 아닌 거래.
- **자유 사용 가능 예산**: 예정·필수 지출과 비상금을 빼고 지금 쓸 수 있는 금액.

## 1. PRD (제품 요구사항)

목표는 여행자가 직접 입력하지 않아도 실제 지출이 예산에 반영되고, 남은 일정이 예산 안에서 끝나도록 돕는 것이다. 모든 자동 항목은 사용자가 수동으로 고치고 되돌릴 수 있어야 한다.

### 1.1 대상 사용자

- **개인 여행자**: 해외에서 카드·현금·교통카드를 섞어 쓰며 환율을 일일이 계산하기 어려운 사용자.
- **동행 여행 그룹**: 공동 경비를 누가 냈는지 추적하고 여행 후 정산해야 하는 2\~6인 그룹.
- &#91;v0.1/v0.2 반영 대기\] 기존 페르소나 통합.

### 1.2 기능 요구사항

P0 = MVP 필수, P1 = 정식 출시 전, P2 = 제휴·정책 검증 후.

| ID | 기능 | 영역 | 우선순위 |
| --- | --- | --- | --- |
| F-01 | 전체 여행 예산 설정·수정 | 예산 | P0 |
| F-02 | 카테고리별 예산 설정 | 예산 | P0 |
| F-03 | 일자별 예산 관리 | 예산 | P0 |
| F-04 | 수동 지출 추가·수정·삭제·복원 | 거래 | P0 |
| F-05 | 다중 통화, 환율·해외 결제 수수료 반영 | 거래 | P0 |
| F-06 | 예상 금액과 확정 청구 금액 구분 | 거래 | P0 |
| F-07 | 중복 결제 자동 감지·통합 | 거래 | P0 |
| F-08 | 결제 취소 및 부분 환불 | 거래 | P0 |
| F-09 | 자동 카테고리 분류 + 사용자 지정 카테고리 | 거래 | P0 |
| F-10 | 현금 잔액 관리 | 자산 | P0 |
| F-11 | 교통카드 잔액 관리 | 자산 | P0 |
| F-12 | 환전·충전 내역 관리 (자산 이동) | 자산 | P0 |
| F-13 | 확정된 결제 예정 금액 관리 | 예산 | P0 |
| F-14 | 실제 자유 사용 가능 예산 계산 | 예산 | P0 |
| F-15 | 예산 초과 방지 알림 | 예산 | P0 |
| F-16 | 향후 예상 여행 비용 분석 (BudgetForecastEngine) | AI | P0 |
| F-17 | 남은 예산 기반 일정 자동 재설계 | AI | P0 |
| F-18 | 영수증 촬영 및 OCR 분석 | 수집 | P1 |
| F-19 | 앱 내부 결제(예약) 내역 자동 반영 | 수집 | P0 |
| F-20 | 예약 확인 이메일 분석 | 수집 | P1 |
| F-21 | 카드 명세서 불러오기 (CSV/PDF 파일) | 수집 | P1 |
| F-22 | Android 카드 결제 알림 자동 인식 | 수집 | P1 |
| F-23 | 결제 문자 분석 (지원 환경만) | 수집 | P2 |
| F-24 | 승인된 금융 데이터 API 연동 | 수집 | P2 |
| F-25 | 동행자별 결제 내역 관리 | 공동 | P1 |
| F-26 | 공동 경비 자동 정산 | 공동 | P1 |
| F-27 | 여행 종료 후 종합 경비 보고서 | 보고 | P1 |
| F-28 | PDF·Excel·CSV 내보내기 | 보고 | P1 |
| F-29 | 자동 수집 권한·공유 범위·보존 기간 관리 | 보안 | P0 |
| F-30 | \[v0.1/v0.2 반영 대기\] 기존 여행 생성·AI 일정 기능 | 일정 | — |

### 1.3 비기능 요구사항

- **정확성**: 금액은 통화별 최소 단위 정수(minor unit)로 저장하며 부동소수점 연산을 쓰지 않는다.
- **응답성**: 신호 수신 후 거래 반영까지 기기 내 2초 이내, 예산 재계산 1초 이내를 목표로 한다.
- **오프라인**: 네트워크 없이 수집·등록·예산 계산이 동작하고, 연결 시 동기화한다.
- **감사 가능성**: 모든 변경은 이력으로 남기고 원본과 사용자 수정본을 분리한다.
- **플랫폼 정책 준수**: Google Play·App Store 정책에 어긋나는 수집은 하지 않는다.

### 1.4 성공 지표

목표치는 초안이며 베타 데이터로 조정한다.

| 지표 | 초안 목표 |
| --- | --- |
| 자동 인식 거래 중 사용자 수정 비율 | 15% 이하 |
| 중복 미감지율 (같은 결제가 2건 이상 남음) | 1% 이하 |
| 여행 종료 시 예산 대비 실제 지출 오차 | ±5% 이내 |
| 재설계 추천 수락률 | 30% 이상 |

## 2. TDD (기술 설계)

민감한 결제 신호는 기기 안에서 파싱·병합하고, 서버에는 민감정보가 제거된 정규화 거래만 올린다. 서버는 동행자 동기화, 환율, 예산 예측, 보고서를 맡는다.

### 2.1 구성 요소

| 계층 | 구성 요소 | 역할 |
| --- | --- | --- |
| 기기(앱) | PaymentSourceAdapter 구현체들 | OS별 수집(알림, 앱 내 결제, 영수증, 이메일 공유, 명세서 파일) |
| 기기(앱) | SignalParser / OnDeviceOcr | 신호를 구조화된 필드로 변환, 신뢰도 산출 |
| 기기(앱) | PiiRedactor | 카드번호 등 민감정보 마스킹·제거 |
| 기기(앱) | TransactionReconciler | 중복 판단, 병합, 상태 전이 |
| 기기(앱) | LocalStore (암호화 SQLite) + SyncQueue | 오프라인 저장, 서버 동기화 대기열 |
| 기기(앱) | BudgetCalculator (경량) | 오프라인 예산 요약 즉시 계산 |
| 서버 | API Gateway + Auth | 인증, 요청 제한, 권한 확인 |
| 서버 | Trip / Transaction Service | 여행·거래·예산 저장, 동기화 충돌 해결 |
| 서버 | FxRateService | 환율 수집·캐시, 거래일 기준 환율 제공 |
| 서버 | BudgetForecastEngine | 최종 예상 비용 계산, 초과·절약 판단 |
| 서버 | ItineraryReplanner | 대체·업그레이드 일정 제안 (v0.2 AI 일정 엔진과 연동) |
| 서버 | SettlementService | 동행자 분담·정산 계산 |
| 서버 | ReportService | 보고서, PDF·Excel·CSV 생성 |
| 서버 | EventBus | transaction.changed 등 도메인 이벤트 발행 |

### 2.2 처리 흐름

1. Adapter가 신호를 받아 원본을 암호화해 기기에만 보관한다 (Original Data Reference).
2. SignalParser가 금액·통화·가맹점·시각·카드 끝 4자리·거래 유형을 추출하고 신뢰도를 매긴다.
3. PiiRedactor가 민감정보를 제거한다.
4. TransactionReconciler가 기존 거래와 비교해 신규 생성, 병합, 상태 갱신 중 하나를 수행한다.
5. 신뢰도가 낮거나 여행 무관 가능성이 있으면 ‘확인 필요’ 함에 넣고 예산에는 반영하지 않는다.
6. 확정된 변경은 SyncQueue를 통해 서버로 전송되고, 서버는 transaction.changed 이벤트를 발행한다.
7. BudgetForecastEngine이 예산을 재계산하고, 임계치를 넘으면 알림과 ItineraryReplanner 제안을 만든다.

### 2.3 OS별 구현

| 수집 방식 | Android | iOS |
| --- | --- | --- |
| 타 앱 결제 알림 | NotificationListenerService, 사용자 명시 동의 + 카드사 앱 화이트리스트 | 지원하지 않음 |
| 결제 문자(SMS) | Google Play SMS 권한 정책 검토 후 결정. 기본은 공유하기로 수동 전달 | 지원하지 않음. 공유하기로 수동 전달만 |
| 앱 내부 결제·예약 | 서버 이벤트로 자동 반영 | 동일 |
| 영수증 OCR | 카메라 + 기기 내 OCR (ML Kit) | 카메라 + Vision 프레임워크 |
| 예약 확인 이메일 | 공유하기 / 전달 주소 / 사용자가 승인한 메일 연동 | Share Extension / 전달 주소 |
| 카드 명세서 | CSV·PDF 파일 가져오기 | 동일 |
| 금융 데이터 API | 공식 제휴·인가 확인 후 (P2) | 동일 |

### 2.4 동기화와 충돌 처리

- 모든 거래는 클라이언트 생성 UUID와 version 번호를 갖는다.
- 서버는 version으로 낙관적 잠금을 적용한다. 충돌 시 사용자 수정(User Modified)이 자동 수집보다 우선한다.
- 동행자 간 공동 경비는 서버가 원본이며 WebSocket 또는 푸시로 변경을 알린다.

### 2.5 기술 스택 (제안)

- 앱: Kotlin(Android) / Swift(iOS) 네이티브 수집 모듈 + 공용 UI는 \[v0.1/v0.2 반영 대기\] 기존 스택 확인 후 결정
- 서버: PostgreSQL, Redis(환율 캐시·작업 큐), REST API + 이벤트 워커
- 환율 출처: 상용 환율 API 1곳 + 예비 1곳 (선정 필요)

## 3. 데이터베이스 ERD

핵심은 transaction 하나에 여러 payment\_signal이 묶이고, 사용자 수정은 transaction\_revision에 따로 쌓이는 구조다. 원본 신호와 수정 이력이 분리되므로 언제든 복원할 수 있다.

```mermaid
erDiagram
  USER ||--o{ TRIP_MEMBER : joins
  TRIP ||--o{ TRIP_MEMBER : has
  TRIP ||--o{ BUDGET : has
  BUDGET ||--o{ BUDGET_CATEGORY : splits
  BUDGET ||--o{ DAILY_BUDGET : splits
  TRIP ||--o{ TRANSACTION : records
  TRANSACTION ||--o{ PAYMENT_SIGNAL : merges
  TRANSACTION ||--o{ TRANSACTION_REVISION : history
  TRANSACTION ||--o{ TRANSACTION_LINK : relates
  TRANSACTION ||--o{ EXPENSE_SPLIT : shares
  TRANSACTION }o--o| RECEIPT : proves
  TRANSACTION }o--o| BOOKING : pays
  TRANSACTION }o--o| ITINERARY_ITEM : links
  TRIP ||--o{ WALLET : owns
  WALLET ||--o{ WALLET_MOVEMENT : moves
  TRIP ||--o{ SCHEDULED_PAYMENT : expects
  TRIP ||--o{ CATEGORY : defines
  TRIP ||--o{ SETTLEMENT : settles
  USER ||--o{ CONSENT : grants
  FX_RATE }o--|| CURRENCY : quotes
```

### 3.1 엔터티 요약

| 테이블 | 주요 컬럼 | 설명 |
| --- | --- | --- |
| trip | id, owner\_id, base\_currency, start\_date, end\_date, status | \[v0.1/v0.2 반영 대기\] 기존 trip 스키마와 병합 |
| trip\_member | trip\_id, user\_id, role(owner/editor/viewer), share\_scope | 동행자와 공유 범위 |
| budget | trip\_id, total\_amount, emergency\_reserve, version | 전체 예산과 비상금 |
| budget\_category | budget\_id, category\_id, amount | 카테고리별 예산 |
| daily\_budget | budget\_id, date, amount, carry\_over\_policy | 일자별 예산 |
| category | id, trip\_id(null=시스템), parent\_id, name, is\_custom | 기본·사용자 지정 카테고리, 하위 분류 |
| transaction | 아래 3.2 참조 | 통합된 단일 거래 |
| payment\_signal | id, transaction\_id, source, raw\_ref(기기 내 암호화 원본 참조), parsed\_json, confidence, received\_at, fingerprint | 거래를 뒷받침하는 원시 신호 |
| transaction\_revision | transaction\_id, version, changed\_fields, actor(user/system), snapshot\_json, created\_at | 수정·삭제·복원 이력 |
| transaction\_link | parent\_id, child\_id, link\_type(refund\_of/capture\_of/release\_of/duplicate\_of) | 승인→확정, 결제→환불 관계 |
| expense\_split | transaction\_id, member\_id, share\_amount, paid\_amount | 공동 경비 분담 |
| wallet | id, trip\_id, owner\_member\_id, type(cash/transit\_card/card), currency, balance | 현금·교통카드 잔액 |
| wallet\_movement | wallet\_id, transaction\_id, delta, balance\_after | 잔액 변화 원장 |
| scheduled\_payment | trip\_id, booking\_id, due\_date, currency, amount, status | 확정된 결제 예정 금액 |
| booking | id, trip\_id, itinerary\_item\_id, provider, is\_paid, is\_locked | 예약. \[v0.1/v0.2 반영 대기\] |
| itinerary\_item | id, trip\_id, date, kind, est\_cost, is\_user\_locked | 일정. \[v0.1/v0.2 반영 대기\] |
| receipt | id, trip\_id, image\_ref, ocr\_json, ocr\_confidence | 영수증 |
| settlement | trip\_id, from\_member, to\_member, currency, amount, status | 정산 결과 |
| consent | user\_id, source, granted\_at, revoked\_at, retention\_days | 자동 수집 권한·보존 기간 |
| fx\_rate | base, quote, rate, as\_of, provider | 환율 스냅샷 |

### 3.2 transaction 필드 정의

금액은 모두 통화별 최소 단위 BIGINT, 환율은 DECIMAL(18,8)이다.

| 필드 | 타입 | 설명 |
| --- | --- | --- |
| transaction\_id | UUID PK | 클라이언트 생성 |
| trip\_id | UUID FK | 여행 |
| user\_id | UUID FK | 결제한 사용자(동행자) |
| payment\_source | ENUM | notification, sms, in\_app, email, receipt\_ocr, statement, manual, bank\_api |
| external\_transaction\_id | VARCHAR NULL | 카드사·PG 승인번호 등. (trip\_id, external\_transaction\_id) 유니크 |
| merchant\_name | VARCHAR | 정규화된 가맹점명 |
| merchant\_location | VARCHAR NULL | 도시/국가 또는 좌표 |
| transaction\_date | TIMESTAMPTZ | 결제 발생 시각(현지 시간대 포함) |
| original\_currency | CHAR(3) | ISO 4217 |
| original\_amount | BIGINT | 현지 통화 금액 |
| exchange\_rate | DECIMAL(18,8) | 적용 환율 (예상 또는 확정) |
| estimated\_base\_amount | BIGINT | 승인 시점 환율 기준 예상 금액 |
| confirmed\_base\_amount | BIGINT NULL | 청구 확정 금액 |
| transaction\_fee | BIGINT | 해외 결제 수수료(기준 통화) |
| payment\_method | ENUM | card, cash, transit\_card, mobile\_pay, bank\_transfer |
| masked\_card\_identifier | VARCHAR(8) NULL | 끝 4자리만 (예: •1234) |
| expense\_category / expense\_subcategory | FK | 카테고리 |
| payment\_status | ENUM | pending, authorized, captured, partially\_refunded, refunded, voided, released, needs\_review, excluded |
| transaction\_type | ENUM | card\_authorization, capture, cancellation, partial\_refund, pre\_authorization, deposit, currency\_exchange, cash\_withdrawal, transit\_topup, purchase(현금·교통카드 사용) |
| linked\_itinerary\_id / linked\_booking\_id / receipt\_id | FK NULL | 연결 대상 |
| shared\_expense\_flag | BOOL | 공동 경비 여부 |
| budget\_inclusion\_flag | BOOL | 예산 합산 여부 (자산 이동은 기본 false) |
| detection\_confidence | DECIMAL(3,2) | 0.00\~1.00, manual은 1.00 |
| user\_modified\_flag | BOOL | 사용자가 한 번이라도 수정했는지 |
| original\_data\_reference | VARCHAR | 최초 payment\_signal ID (원본은 기기에만) |
| deleted\_at | TIMESTAMPTZ NULL | 소프트 삭제 (복원 지원, 추가 필드) |
| version | INT | 낙관적 잠금 (추가 필드) |
| created\_at / updated\_at | TIMESTAMPTZ |  |

## 4. REST API

기본 경로는 `/api/v1`, 인증은 OAuth 2.0 Bearer 토큰이다. 쓰기 요청은 `Idempotency-Key` 헤더를 필수로 받고, 수정·삭제는 `If-Match: <version>`으로 충돌을 막는다. 금액은 `{"amount": 12500, "currency": "JPY"}`처럼 최소 단위 정수로 주고받는다.

### 4.1 예산

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | /trips/{tripId}/budget | 전체·카테고리·일자별 예산 |
| PUT | /trips/{tripId}/budget | 전체 예산, 비상금 설정·수정 |
| PUT | /trips/{tripId}/budget/categories | 카테고리별 예산 일괄 설정 |
| PUT | /trips/{tripId}/budget/daily/{date} | 일자별 예산 설정 |
| GET | /trips/{tripId}/budget/summary | 실제 지출, 잔여 예산, 자유 사용 가능 예산, 예상 최종 비용 |
| GET | /trips/{tripId}/forecast | BudgetForecastEngine 결과(초과·절약 예상, 근거) |

### 4.2 거래

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | /trips/{tripId}/transactions | 목록. 필터: status, type, category, date, member, needsReview, includeDeleted |
| POST | /trips/{tripId}/transactions | 수동 등록 (payment\_source=manual) |
| GET | /transactions/{txId} | 상세 + 연결 신호 + 연결 거래 |
| PATCH | /transactions/{txId} | 수정. user\_modified\_flag=true, revision 생성 |
| DELETE | /transactions/{txId} | 소프트 삭제 |
| POST | /transactions/{txId}/restore | 삭제 복원 |
| POST | /transactions/{txId}/revert | 특정 version 또는 원본 신호 값으로 되돌리기 |
| GET | /transactions/{txId}/revisions | 수정 이력 |
| POST | /transactions/{txId}/confirm | ‘확인 필요’ 거래 승인 (여행 포함) |
| POST | /transactions/{txId}/exclude | 여행 무관으로 제외 |
| POST | /transactions/{txId}/merge | 사용자가 직접 두 거래를 중복으로 병합 |
| POST | /transactions/{txId}/split | 병합 취소(잘못된 자동 병합 분리) |
| POST | /transactions/{txId}/refunds | 부분·전체 환불 수동 등록 |

### 4.3 신호 수집

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| POST | /trips/{tripId}/signals | 기기에서 정규화·민감정보 제거된 신호 일괄 업로드. 응답: 생성/병합/갱신/검토 필요 결과 |
| POST | /trips/{tripId}/receipts | 영수증 이미지 + 기기 OCR 결과 업로드 |
| POST | /trips/{tripId}/statements | 카드 명세서 CSV·PDF 가져오기 (비동기, jobId 반환) |
| GET | /jobs/{jobId} | 가져오기 진행 상태 |
| POST | /trips/{tripId}/emails/parse | 공유된 예약 확인 이메일 분석 |

### 4.4 자산·예정 금액

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET/POST | /trips/{tripId}/wallets | 현금·교통카드 지갑 목록·생성 |
| POST | /wallets/{walletId}/adjust | 실제 잔액 맞추기 (차이는 ‘미분류 현금 지출’로 기록) |
| GET/POST | /trips/{tripId}/scheduled-payments | 확정 결제 예정 금액 |
| GET | /fx-rates?base=KRW&quote=JPY&at= | 환율 조회 |

### 4.5 일정 재설계

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | /trips/{tripId}/replan/proposals | 최신 재설계 제안 (절약형/업그레이드형) |
| POST | /trips/{tripId}/replan/proposals | 수동 재설계 요청 (mode=save/upgrade) |
| POST | /replan/proposals/{id}/apply | 선택한 항목만 적용. 추가 결제·예약 변경은 별도 승인 단계 |
| POST | /replan/proposals/{id}/reject | 거절 |

### 4.6 동행·정산·보고서·보안

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| PUT | /transactions/{txId}/splits | 공동 경비 분담 설정 (균등/비율/금액) |
| GET | /trips/{tripId}/settlement | 정산 결과(최소 송금 횟수) |
| POST | /settlements/{id}/mark-paid | 송금 완료 표시 |
| GET | /trips/{tripId}/report | 종합 경비 보고서 |
| POST | /trips/{tripId}/exports | format=pdf·xlsx·csv, 비동기 생성 |
| GET/PUT | /me/consents | 자동 수집 권한·보존 기간 조회·변경 |
| DELETE | /me/consents/{source} | 권한 철회 (해당 출처 수집 즉시 중단) |
| DELETE | /trips/{tripId}/payment-data | 결제 정보 완전 삭제 (원본 신호·영수증 이미지 포함) |

### 4.7 응답 예시: 신호 업로드

```json
{
  "results": [
    { "signalId": "sg_01", "action": "merged", "transactionId": "tx_9a", "matchScore": 0.94 },
    { "signalId": "sg_02", "action": "needs_review", "transactionId": "tx_9b", "reason": "OUTSIDE_TRIP_DATES" }
  ],
  "budgetSummary": { "actualSpent": 1284000, "remaining": 716000, "freeToSpend": 212000, "currency": "KRW" }
}
```

## 5. 클래스 구조

수집은 PaymentSourceAdapter 하나의 인터페이스 뒤로 숨기고, 병합·상태 전이·예산 계산은 플랫폼과 무관한 도메인 계층에 둔다. 같은 도메인 코드를 프로토타입의 가상 이벤트 생성기(SimulatedAdapter)에도 그대로 쓴다.

```mermaid
classDiagram
  class PaymentSourceAdapter {
    <<interface>>
    +sourceType: PaymentSource
    +isAvailable(platform) bool
    +requestPermission() ConsentResult
    +start(listener: SignalListener)
    +stop()
    +revoke()
  }
  PaymentSourceAdapter <|.. AndroidNotificationAdapter
  PaymentSourceAdapter <|.. AndroidSmsAdapter
  PaymentSourceAdapter <|.. InAppPaymentAdapter
  PaymentSourceAdapter <|.. EmailShareAdapter
  PaymentSourceAdapter <|.. ReceiptOcrAdapter
  PaymentSourceAdapter <|.. StatementImportAdapter
  PaymentSourceAdapter <|.. BankApiAdapter
  PaymentSourceAdapter <|.. SimulatedAdapter
  class SignalParser {
    +parse(raw) ParsedSignal
  }
  class PiiRedactor {
    +redact(ParsedSignal) ParsedSignal
  }
  class TransactionReconciler {
    +reconcile(ParsedSignal) ReconcileResult
    -findCandidates(signal) Transaction[]
    -score(signal, tx) double
  }
  class TransactionStateMachine {
    +apply(tx, event) Transaction
  }
  class TransactionRepository
  class FxRateService {
    +rateAt(base, quote, time) Rate
  }
  class BudgetCalculator {
    +summarize(trip) BudgetSummary
  }
  class BudgetForecastEngine {
    +forecast(trip) Forecast
  }
  class ItineraryReplanner {
    +propose(trip, forecast, mode) ReplanProposal
  }
  class SettlementService {
    +settle(trip) Settlement[]
  }
  class WalletService {
    +applyMovement(tx)
  }
  SignalParser --> PiiRedactor
  PiiRedactor --> TransactionReconciler
  TransactionReconciler --> TransactionStateMachine
  TransactionReconciler --> TransactionRepository
  TransactionReconciler --> FxRateService
  TransactionRepository --> WalletService
  TransactionRepository --> BudgetForecastEngine : transaction.changed
  BudgetForecastEngine --> BudgetCalculator
  BudgetForecastEngine --> ItineraryReplanner
```

### 5.1 주요 클래스 책임

| 클래스 | 책임 | 비고 |
| --- | --- | --- |
| PaymentSourceAdapter | 출처별 수집, 권한 요청·철회 | 플랫폼에서 불가능한 어댑터는 isAvailable=false |
| SignalParser | 카드사별 템플릿 + 규칙 + (선택) 기기 내 경량 모델로 필드 추출 | 실패 시 confidence 낮게 |
| PiiRedactor | 카드번호 패턴(13\~19자리), CVC, 전화번호, 이름 제거 | 서버 전송 직전 항상 실행 |
| TransactionReconciler | 후보 검색, 중복 점수, 병합·생성·검토 결정 | 7.2절 알고리즘 |
| TransactionStateMachine | 승인→확정→환불 등 허용된 전이만 수행 | 7.3절 |
| BudgetCalculator | 실제 지출, 잔여, 자유 사용 가능 예산 계산 | 기기·서버 공용 로직 |
| BudgetForecastEngine | 남은 일정의 예상 비용 + 일평균 소비 추세로 최종 비용 예측 | transaction.changed마다 실행 |
| ItineraryReplanner | 잠금·결제 완료 항목을 제외하고 대체안 생성 | \[v0.1/v0.2 반영 대기\] v0.2 AI 일정 엔진 인터페이스와 연결 |
| WalletService | 환전·인출·충전 시 잔액 이동, 현금·교통카드 사용 시 차감 |  |
| SettlementService | 분담비와 실제 결제액 차이로 최소 송금 경로 계산 |  |

## 6. 화면별 UI 명세

v0.3에서 새로 추가하거나 바뀌는 화면은 12개다. 기존 여행 홈·일정 화면은 \[v0.1/v0.2 반영 대기\] 후 연결 지점만 수정한다.

| ID | 화면 | 핵심 구성 요소 | 주요 동작·상태 |
| --- | --- | --- | --- |
| S-01 | 예산 대시보드 | 자유 사용 가능 예산(큰 숫자), 실제 지출/잔여 막대, 예상 최종 비용, 오늘 예산 잔액, 카테고리별 사용률, ‘확인 필요 N건’ 배지 | 초과 예상 시 경고 배너 → S-08. 오프라인이면 ‘마지막 동기화 시각’ 표시 |
| S-02 | 예산 설정 | 전체 예산·기준 통화, 비상금, 카테고리 슬라이더, 일자별 예산 달력, 이월 정책 | 카테고리 합계가 전체 초과 시 저장 불가 + 안내 |
| S-03 | 거래 목록 | 날짜별 그룹, 출처 아이콘, 상태 칩(승인/확정/환불/자산 이동), 현지 통화 + 기준 통화 금액, 필터, ‘삭제된 항목 보기’ | 스와이프 삭제 → ‘되돌리기’ 스낵바 5초. 확정 전 금액은 ‘약 ’ 접두어 |
| S-04 | 거래 상세·편집 | 모든 필드 편집, 연결된 신호 목록(알림·영수증·이메일), 환율·수수료 내역, 연결 일정/예약, 공동 경비 분담, 수정 이력 | ‘원본으로 되돌리기’, ‘병합 취소’, ‘환불 안내’(해당 사이트 환불 페이지로 이동만, 앱이 환불을 처리하지 않음). 사용자 수정 필드는 연필 아이콘 |
| S-05 | 수동 지출 추가 | 금액 키패드, 통화(현지 통화 기본), 결제 수단(현금·카드·교통카드), 카테고리 추천, 메모, 영수증 첨부 | 현금 선택 시 지갑 잔액 차감 미리보기. 3탭 이내 저장 목표 |
| S-06 | 확인 필요 함 | 신뢰도 낮음·여행 무관 의심·중복 의심 카드, 사유 표시 | 카드별 ‘여행에 포함’/‘제외’/‘같은 결제로 합치기’/‘따로 두기’ |
| S-07 | 지갑(현금·교통카드) | 통화별 현금 잔액, 교통카드 잔액, 환전·충전 내역, 실제 잔액 맞추기 | 차액은 ‘미분류 현금 지출’로 등록할지 묻기 |
| S-08 | 일정 재설계 제안 | 현재 vs 제안 비교(일자별), 항목별 절감·추가 금액, 잠금·결제 완료 항목 자물쇠 표시, 절약형/업그레이드형 탭 | 항목별 체크 후 ‘선택 적용’. 결제·예약 변경이 필요한 항목은 별도 확인 모달 |
| S-09 | 동행·정산 | 멤버별 결제액·분담액·차액, 송금 추천(A→B 금액), 공동 경비 목록 | ‘송금 완료’ 표시. 실제 송금은 앱 밖에서 |
| S-10 | 보고서·내보내기 | 예산 대비 실적, 카테고리·일자·통화별 합계, 수수료 합계, 정산 요약 | PDF·Excel·CSV 선택, 공유 시트 |
| S-11 | 데이터·권한 설정 | 출처별 자동 수집 토글(OS에서 불가능한 항목은 이유와 함께 비활성), 동행자 공유 범위, 보존 기간, 결제 정보 삭제 | 철회·삭제는 영향 범위를 보여주는 확인 단계 후 실행 |
| S-12 | 계정 연결 | 연결된 계정(방식·저장 위치·상태), 연결할 수 있는 서비스 목록(예약 사이트·카드사), 서비스별 추천 로그인 방식 | 공식 로그인·토큰이 있으면 비밀번호 입력을 아예 보여주지 않음. 비밀번호는 휴대폰 보안 저장소에만. 카드사·은행 비밀번호는 별도 동의 후 연결. ‘해제’ 시 저장된 로그인 정보까지 삭제 |

**공통 규칙**

- 금액 표기: 현지 통화 금액을 크게, 기준 통화 환산액을 작게. 확정 전은 ‘약’, 확정 후에는 접두어 없이 표기.
- 자동 등록 알림: ‘¥1,200 로슨 시부야점 등록됨 · 식비’ 형태, 탭하면 S-04.
- 색상만으로 상태를 구분하지 않고 텍스트 칩을 함께 쓴다 (접근성).

## 7. 결제 데이터 처리 알고리즘

모든 신호는 ‘정규화 → 중복 판단 → 상태 전이 → 예산 재계산’ 순서로 처리되며, 한 거래는 예산에 한 번만, 한 가지 금액으로 들어간다.

### 7.1 정규화

1. 금액: 통화별 소수 자릿수(JPY 0, USD 2, KWD 3)에 맞춰 최소 단위 정수로 변환한다.
2. 시각: 기기 시간대와 가맹점 위치 시간대를 모두 기록하고 UTC로 저장한다. 카드사 알림이 한국 시각으로 오는 경우를 보정한다.
3. 가맹점명: 대소문자·공백·법인 접미어(INC, CO., LTD, 株式会社)·PG 접두어(PAYPAL \*, SQ \*)를 제거한 비교용 키를 만든다.
4. 거래 유형 판별: ‘취소’, ‘환불’, ‘승인’, ‘매입’, ‘ATM’, ‘환전’, ‘충전’ 등 키워드와 가맹점 MCC로 transaction\_type을 정한다.
5. 여행 관련성: 여행 기간(전후 예약은 ±30일), 결제 통화가 방문국 통화인지, 가맹점 위치, 반복 결제(구독·국내 공과금) 여부로 0\~1 점수를 매긴다.
6. 신뢰도: detection\_confidence = 파싱 신뢰도 × 여행 관련성. 0.7 미만이면 needs\_review로 보내고 예산에서 제외한다.

### 7.2 중복 판단과 병합

1. **동일 신호 재수신**: (source, 원문 해시) fingerprint가 같으면 버린다.
2. **외부 거래 ID 일치**: 같은 여행에 같은 external\_transaction\_id가 있으면 그 거래에 병합하거나 상태를 갱신한다.
3. **후보 검색**: 같은 여행·같은 통화이고, 시간 차이가 출처 조합별 창 안에 드는 거래. 알림↔알림 10분, 알림↔영수증 2시간, 이메일·명세서↔기타 72시간.
4. **점수 계산**: 아래 가중치의 합. 단, 카드 끝 4자리가 서로 다르면 즉시 다른 거래로 본다.
5. **결정**: 0.85 이상 자동 병합, 0.60\~0.85 ‘중복 의심’으로 확인 요청(예산에는 한 건만 반영), 0.60 미만 신규 거래.
6. **필드 병합 우선순위**: 사용자 수정값 > 금융 API·명세서 > 카드 알림·문자 > 앱 내 결제 > 이메일 > 영수증 OCR. 단 가맹점 상세명과 품목은 영수증을 우선한다.
7. 같은 가맹점·같은 금액이 짧은 시간에 두 번 나오더라도 외부 거래 ID가 다르면 실제 두 번 결제한 것으로 본다 (예: 커피 2잔 따로 결제).

| 요소 | 가중치 | 만점 기준 |
| --- | --- | --- |
| 금액 | 0.35 | 완전 일치. 영수증·이메일은 팁·환율 차이로 ±3% 이내면 0.25 |
| 가맹점 | 0.25 | 정규화 키 문자열 유사도(Jaro-Winkler) ≥ 0.9 |
| 시간 | 0.20 | 창 내에서 가까울수록 선형으로 높음 |
| 카드 식별 | 0.15 | 끝 4자리 일치 (한쪽 없음이면 0.07) |
| 출처 보완성 | 0.05 | 서로 다른 출처 유형 |

### 7.3 거래 상태 전이

```mermaid
stateDiagram-v2
  [*] --> authorized : 카드 승인 / 임시 승인 / 보증금
  [*] --> captured : 현금·교통카드 사용, 수동 등록, 명세서
  [*] --> needs_review : 신뢰도 < 0.7
  needs_review --> authorized : 사용자 포함
  needs_review --> excluded : 사용자 제외
  authorized --> captured : 청구 확정 (금액 변경 가능)
  authorized --> voided : 승인 취소(전체 취소)
  authorized --> released : 임시 승인·보증금 해제 / 30일 만료
  captured --> partially_refunded : 부분 환불
  partially_refunded --> partially_refunded : 추가 부분 환불
  partially_refunded --> refunded : 누적 환불 = 확정 금액
  captured --> refunded : 전체 환불(매입 취소)
```

- 환불은 별도 거래(transaction\_type=partial\_refund/cancellation)로 만들고 transaction\_link(refund\_of)로 원거래에 연결한다. 누적 환불액은 원거래 확정 금액을 넘을 수 없다.
- 환불의 기준 통화 금액은 환불일 환율로 계산한다. 환율 차이로 생기는 손익은 ‘환율 차손’으로 따로 표시한다.
- 확정 없이 취소 신호가 먼저 오면(순서 뒤바뀜) 후보 거래와 연결하고, 없으면 보류했다가 승인 신호가 오면 합친다.

### 7.4 환율·수수료

```latex
\text{estimated} = \text{original} \times r_{\text{승인일}} \times (1 + f_{\text{카드}})
```

- f는 카드별 해외 결제 수수료율(브랜드 + 카드사)로 사용자가 설정하며, transaction\_fee에 분리 저장한다.
- 명세서·금융 API에서 확정 금액이 오면 confirmed\_base\_amount로 덮고 차액을 기록한다. 예산 계산은 확정 금액이 있으면 항상 확정 금액을 쓴다.
- 현지 통화 현금 지출은 그 현금을 환전할 때의 가중평균 취득 환율로 환산한다 (실제로 쓴 원화 기준).
- 환전·인출·충전 자체는 자산 이동(budget\_inclusion\_flag=false)이지만, 그때 발생한 ATM 수수료·환전 수수료는 ‘수수료’ 카테고리 지출로 따로 잡는다.

### 7.5 예산 계산

거래마다 ‘유효 금액’을 하나만 정해 중복 합산을 막는다. 확정 금액이 있으면 확정 금액, 없고 authorized 상태면 예상 금액, 그 외(voided, released, excluded, needs\_review, 자산 이동, 삭제됨)는 0이다.

```latex
\text{실제 지출} = \sum \text{확정 지출} + \sum \text{미확정 유효 승인} - \sum \text{환불}
```

```latex
\text{잔여 예산} = \text{전체 예산} - \text{실제 지출}
```

```latex
\text{자유 사용 가능} = \text{잔여} - \text{확정 결제 예정} - \text{향후 필수 예상} - \text{비상금}
```

- **결제 예정 금액과의 중복 방지**: 거래가 linked\_booking\_id로 예약에 연결되면 그 scheduled\_payment는 paid가 되어 ‘결제 예정’ 합계에서 빠진다. 부분 결제면 남은 금액만 남긴다.
- **향후 필수 예상**: 남은 일정 항목 중 결제·예약되지 않은 필수 항목(숙박, 이동, 식사 기본값)의 est\_cost 합. 이미 scheduled\_payment가 있는 항목은 제외한다.
- **보증금·임시 승인**: 실제 지출에 넣지 않고 ‘보류 중 금액’으로 별도 표시한다. 매입으로 전환되면 그때 지출에 들어간다. (11절 미결 사항 참조)
- **일자별 예산**: 거래 현지 날짜 기준으로 배정한다. 숙박처럼 여러 날에 걸친 비용은 일수로 균등 배분할 수 있다. 남은 일자 예산은 이월 정책(다음 날 이월 / 잔여 예산으로 복귀)을 따른다.
- **알림 임계치**: 카테고리·일자 예산 80%·100%, 예상 최종 비용이 (전체 예산 − 비상금)을 넘을 때.

공동 경비는 개인 예산에 본인 분담액만 반영한다 (예: 3인 균등이면 1/3). 정산은 7.8절에서 별도로 계산한다.

### 7.6 BudgetForecastEngine

```latex
\text{예상 최종 비용} = \text{실제 지출} + \text{결제 예정} + \text{향후 필수 예상} + \text{남은 일수} \times \text{일평균 재량 지출}
```

- 일평균 재량 지출 = 지난 날들의 실제 재량 지출(일정에 없던 지출) 평균과 계획값의 가중 평균. 여행 초반에는 계획값 비중을 높게, 지날수록 실적 비중을 높게 한다.
- 편차 = (전체 예산 − 비상금) − 예상 최종 비용. 음수면 초과 예상, 전체 예산의 5% 이상 양수면 절약.

### 7.7 일정 재설계 (ItineraryReplanner)

1. 대상 항목: 남은 일정 중 is\_paid=false이고 is\_user\_locked=false인 항목만. 결제 완료 예약과 고정 일정은 절대 바꾸지 않는다.
2. 초과 시: 항목별 대체안(저렴한 음식점, 대중교통, 무료 관광지, 대체 일정)을 만들고 ‘절감액 ÷ 만족도 손실’이 큰 순서로 골라 부족액을 채울 때까지 담는다.
3. 절약 시: 사용자가 업그레이드 추천을 켜둔 경우에만 고급 식당·추가 관광·교통 편의 업그레이드를 여유액의 70% 한도에서 제안한다.
4. 제안만 만들고 자동 적용하지 않는다. 추가 결제·예약 변경은 사용자 승인 후에만 실행한다.
5. &#91;v0.1/v0.2 반영 대기\] 대체 장소 추천은 v0.2 AI 일정 엔진의 후보 생성 기능을 재사용한다.

### 7.8 정산

1. 멤버별 순액 = 실제 결제한 공동 경비 − 분담해야 할 금액 (기준 통화, 환불 반영).
2. 채무자와 채권자를 금액 순으로 정렬해 큰 금액부터 매칭하는 탐욕법으로 송금 횟수를 줄인다 (n명이면 최대 n−1회).
3. 끝자리 반올림 차액은 결제를 가장 많이 한 멤버에게 배정해 합계를 맞춘다.

## 8. 보안 정책

수집하지 않는 것이 가장 강한 보호다. 민감정보는 기기 밖으로 나가지 않고, 서버는 여행 경비 계산에 필요한 최소 필드만 보관한다.

### 8.1 수집 금지 항목

- 전체 카드번호, CVC, 카드 비밀번호, 인증서·OTP.
- (2026-11-29 변경) 금융기관 계정 연결은 허용한다: 공식 연동(마이데이터 등 OAuth·토큰) 우선, 공식 연동이 없을 때만 사용자 동의 후 아이디·비밀번호를 기기 보안 저장소에만 보관하고 서버로 보내지 않는다.
- PiiRedactor가 13\~19자리 숫자열(Luhn 검사 통과)을 발견하면 끝 4자리만 남기고 나머지는 폐기한다. 원문 로그에도 남기지 않는다.

### 8.2 데이터 처리 위치

| 데이터 | 저장 위치 | 서버 전송 |
| --- | --- | --- |
| 알림·문자 원문 | 기기(암호화), 보존 기간 후 자동 삭제 | 하지 않음 |
| 영수증 이미지 | 기기, 사용자가 백업을 켜면 서버(암호화) | 선택 |
| 이메일 본문 | 분석 후 즉시 폐기, 추출 필드만 보관 | 추출 필드만 |
| 정규화 거래 | 기기 + 서버 | 민감정보 제거 후 |
| 카드 식별 | 끝 4자리 + 사용자가 지은 별칭 | 끝 4자리만 |

### 8.3 암호화와 접근 통제

- 통신: TLS 1.3, 모바일 앱은 인증서 피닝.
- 기기 저장: SQLCipher(AES-256), 키는 Android Keystore / iOS Keychain(Secure Enclave)에 보관.
- 서버 저장: 디스크 암호화 + 가맹점 위치·메모 컬럼은 KMS 기반 필드 암호화.
- 권한: 여행 단위 RBAC(owner/editor/viewer). 동행자는 공동 경비와 사용자가 공유한 개인 지출만 본다. 개인 지출은 기본 비공개.
- 감사 로그: 조회·수정·내보내기·삭제를 기록하되 금액 외 민감 내용은 남기지 않는다.

### 8.4 사용자 통제

- 출처별 자동 수집은 명시적 동의(opt-in) 후 켜지고, 동의 화면에서 읽는 범위와 쓰는 방식을 설명한다.
- 권한 철회 시: 해당 Adapter 즉시 중단, 대기 중인 원문 삭제, 이미 등록된 거래는 유지할지 삭제할지 사용자가 선택.
- 보존 기간: 원문 신호 기본 30일, 거래·보고서 기본 여행 종료 후 1년 (사용자 변경 가능).
- 결제 정보 삭제: 요청 후 서버·백업에서 30일 이내 영구 삭제, 기기에서는 즉시 삭제. 공동 경비는 다른 멤버의 정산 기록을 위해 금액·날짜만 익명으로 남길지 결정 필요.
- 원본과 수정본 분리: payment\_signal(원본)은 수정하지 않고, 사용자 변경은 transaction\_revision에만 쌓는다.

### 8.5 정책·법규 검토 항목

- Google Play: NotificationListenerService는 핵심 기능 고지와 동의 화면 필수. SMS 권한은 기본 SMS 앱이 아니면 제한되므로 예외 승인 가능성 확인 후 결정.
- App Store: 타 앱 알림·문자 접근 기능은 설계에서 제외.
- 한국: 개인정보 보호법, 신용정보법(마이데이터) 적용 여부, 전자금융거래법 대상 여부를 법률 검토 (법률 자문 필요).
- 해외 이용자: GDPR 적용 시 데이터 이동권·삭제권 대응.

## 9. 테스트 계획

필수 16개 시나리오를 도메인 단위 테스트와 가상 이벤트 통합 테스트로 검증한다. 고정 테스트 데이터는 기준 통화 KRW, 여행지 일본(JPY), 테스트 환율 1 JPY = 9.00 KRW, 해외 결제 수수료 1.25%, 전체 예산 2,000,000원, 비상금 200,000원이다. ‘프로토타입’ 열은 초기 웹 프로토타입에서 버튼 하나로 재현되는지를 뜻한다.

| # | 시나리오 | 입력(가상 이벤트) | 기대 결과 | 프로토타입 |
| --- | --- | --- | --- | --- |
| T-01 | 동일 결제 알림 중복 수신 | 같은 카드 알림(¥3,000) 2회 | 거래 1건, 실제 지출 +27,338원 한 번만 | 예 |
| T-02 | 승인 후 청구 금액 변경 | 승인 ¥10,000 → 확정(환율 9.12) 92,340원 | 상태 captured, 예산에는 확정 금액만 반영, 차액 표시 | 예 |
| T-03 | 전체 결제 취소 | 승인 후 같은 승인번호 취소 | voided, 실제 지출 원복 | 예 |
| T-04 | 부분 환불 | 확정 ¥20,000 중 ¥5,000 환불 | partially\_refunded, 지출은 ¥15,000 해당액, 누적 환불 상한 검사 | 예 |
| T-05 | 영수증과 카드 결제 중복 | 카드 알림 + 1시간 뒤 같은 가맹점 영수증 | 자동 병합(점수 ≥ 0.85), 품목은 영수증에서 | 예 |
| T-06 | 현금 환전 및 사용 | 450,000원 → ¥50,000 환전, 현금 ¥2,000 사용 | 환전은 지출 0, 현금 잔액 ¥48,000, 사용은 18,000원 지출 | 예 |
| T-07 | 교통카드 충전 및 사용 | ¥5,000 충전, ¥210 승차 | 충전은 지출 0, 잔액 ¥4,790, 승차만 교통비 | 예 |
| T-08 | 해외 결제 환율 차이 | 승인 시 9.00, 확정 시 9.12 | confirmed\_base\_amount 갱신, 예산 재계산, 차액 기록 | 예 |
| T-09 | 여행과 무관한 결제 제외 | 여행 중 국내 원화 구독 결제 | needs\_review, 예산 미반영, 제외 시 excluded | 예 |
| T-10 | 오프라인 결제 등록 | 네트워크 끊긴 상태에서 수동 3건 | 기기 예산 즉시 반영, 재연결 시 중복 없이 동기화 | 예(오프라인 토글) |
| T-11 | 사용자 수동 수정 및 복원 | 금액·카테고리 수정 → 삭제 → 복원 → 원본으로 되돌리기 | 각 단계 이력 존재, 이후 자동 신호가 수정값을 덮지 않음 | 예 |
| T-12 | 예산 초과에 따른 일정 재설계 | 큰 지출로 예상 최종 비용이 한도 초과 | 경고 + 절약형 제안, 잠금·결제 완료 항목 불변, 적용은 승인 후 | 예 |
| T-13 | 동행자 간 공동 경비 동기화 | A가 등록한 공동 경비를 B가 수정 | version 충돌 없이 반영, 동시 수정 시 409 + 병합 안내 | 아니오(서버 필요) |
| T-14 | 정산 금액 계산 | 3인, 공동 경비 4건 | 송금 ≤ 2회, 합계 일치, 반올림 차액 처리 | 예 |
| T-15 | 사용자 권한 철회 | 알림 수집 철회 후 알림 수신 | 신호 무시, 대기 원문 삭제, 기존 거래 유지 | 예 |
| T-16 | 결제 정보 삭제 | 결제 정보 전체 삭제 | 거래·신호·영수증 제거, 예산은 0 지출로 재계산 | 예 |

### 9.1 테스트 수준

- **단위**: TransactionReconciler, TransactionStateMachine, BudgetCalculator, SettlementService. 속성 기반 테스트로 ‘어떤 이벤트 순서에서도 한 거래는 한 번만 합산’ 불변식을 검사한다.
- **파서 회귀**: 카드사·국가별 알림 문구 샘플 코퍼스(익명화)로 추출 정확도 95% 이상 유지.
- **통합**: SimulatedAdapter로 위 16개 시나리오를 자동 재생.
- **보안**: 서버 요청 본문에 카드번호 패턴이 없는지 검사하는 자동 테스트, 침투 테스트(출시 전).
- **기기**: Android 3종·iOS 2종 실기기에서 권한 흐름과 백그라운드 수신 확인.

## 10. 단계별 개발 로드맵

가상 이벤트 프로토타입으로 도메인 로직을 먼저 검증하고, 실제 금융 데이터는 정책·제휴 검증이 끝난 마지막 단계에서만 연동한다. 기간은 팀 규모가 정해지면 채운다.

| 단계 | 범위 | 다음 단계로 가는 관문 |
| --- | --- | --- |
| 0단계 · 도메인 엔진 (저장소 반영 완료) | `packages/core` 결제 엔진, `apps/server` 메모리 저장 REST API, 가상 결제 이벤트, 필수 테스트 16개 | 필수 테스트 전부 통과 |
| 1단계 · MVP | React Native 앱 화면, PostgreSQL·Redis, OAuth 2.0, WebSocket/푸시 동기화, 환율 API, PDF 렌더러, 영수증 OCR(ML Kit / Vision) | 내부 베타에서 중복 병합 임계치 보정 |
| 2단계 · 자동 수집 | Android NotificationListenerService(카드사 앱 화이트리스트), iOS Share Extension, 이메일 전달 주소, 명세서 PDF | Google Play 정책·개인정보 검토 통과 |
| 3단계 · 금융 연동 | 승인된 금융 데이터 API(마이데이터 등) `bank_api` 어댑터 | 공식 제휴·법률 검토 완료 |

각 단계는 바로 앞 관문을 통과해야 시작하며, \[v0.1/v0.2 반영 대기\] 기존 로드맵과 겹치는 항목은 통합 후 재배치한다.

## 11. 미결 사항

아래는 설계에서 임시로 정한 값이며, 결정되면 해당 절을 고친다.

- [ ] v0.1·v0.2 요구사항 문서 공유 및 통합 (\[v0.1/v0.2 반영 대기\] 표시 전체)
- [ ] 보증금·임시 승인을 실제 지출에서 빼고 ‘보류 중’으로 따로 보여줄지 (현재 설계는 제외)
- [ ] 중복 자동 병합 임계치 0.85 / 확인 요청 0.60 값의 베타 데이터 보정
- [ ] 카드별 해외 결제 수수료율 기본값 (테스트는 1.25% 가정)
- [ ] 환율 API 제공사 선정 및 환율 기준 시각(승인 시각 vs 매입 확정일)
- [ ] 결제 정보 삭제 시 다른 동행자의 정산 기록을 익명으로 남길지
- [ ] Android SMS 권한 예외 승인 가능성 (Google Play 정책 검토)
- [ ] 국내 금융 데이터 연동 방식(마이데이터 등)과 법률 검토 범위
- [x] 클라이언트 기술 스택: React Native + TypeScript (2026-11-29 결정). 결제 엔진은 `@travel-one/core`를 앱과 서버가 공유
