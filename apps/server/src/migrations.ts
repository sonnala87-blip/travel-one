/**
 * PostgreSQL 스키마 (설계 문서 3절 ERD의 1단계 부분).
 *
 * 여행 원장은 trip.state(JSONB)에 통째로 저장해 그대로 복원하고, 조회·보고용으로 거래를
 * transaction 테이블에 펼쳐 둔다 (3.2 필드). 금액은 BIGINT 최소 단위, 환율은 NUMERIC(18,8).
 * 비밀번호·카드사 토큰 같은 계정 연결 비밀값 컬럼은 일부러 두지 않는다.
 */
export const MIGRATIONS: Array<{ version: number; name: string; sql: string }> = [
  {
    version: 1,
    name: 'init',
    sql: `
CREATE TABLE app_user (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL
);

-- 소셜 로그인(카카오·애플·구글 등) 연결. 1단계 다음 작업에서 사용.
CREATE TABLE auth_identity (
  provider   TEXT NOT NULL,
  subject    TEXT NOT NULL,
  user_id    TEXT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (provider, subject)
);

CREATE TABLE auth_session (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  refresh_hash TEXT NOT NULL UNIQUE,
  created_at   TIMESTAMPTZ NOT NULL,
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ,
  replaced_by  TEXT
);
CREATE INDEX auth_session_user ON auth_session(user_id);

CREATE TABLE trip (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  base_currency CHAR(3) NOT NULL,
  start_date    DATE NOT NULL,
  version       INTEGER NOT NULL,
  state         JSONB NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE trip_member (
  trip_id TEXT NOT NULL REFERENCES trip(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  name    TEXT NOT NULL,
  PRIMARY KEY (trip_id, user_id)
);
CREATE INDEX trip_member_user ON trip_member(user_id);

CREATE TABLE "transaction" (
  transaction_id          TEXT PRIMARY KEY,
  trip_id                 TEXT NOT NULL REFERENCES trip(id) ON DELETE CASCADE,
  user_id                 TEXT NOT NULL,
  payment_source          TEXT NOT NULL,
  external_transaction_id TEXT,
  merchant_name           TEXT NOT NULL,
  transaction_date        TIMESTAMPTZ NOT NULL,
  original_currency       CHAR(3) NOT NULL,
  original_amount         BIGINT NOT NULL,
  exchange_rate           NUMERIC(18,8),
  estimated_base_amount   BIGINT NOT NULL,
  confirmed_base_amount   BIGINT,
  transaction_fee         BIGINT NOT NULL DEFAULT 0,
  payment_method          TEXT NOT NULL,
  masked_card_identifier  VARCHAR(8),
  payment_status          TEXT NOT NULL,
  transaction_type        TEXT NOT NULL,
  shared_expense_flag     BOOLEAN NOT NULL,
  budget_inclusion_flag   BOOLEAN NOT NULL,
  deleted_at              TIMESTAMPTZ,
  version                 INTEGER NOT NULL,
  doc                     JSONB NOT NULL
);
CREATE INDEX transaction_trip_date ON "transaction"(trip_id, transaction_date);
CREATE INDEX transaction_trip_ext ON "transaction"(trip_id, external_transaction_id);

CREATE TABLE user_settings (
  user_id            TEXT PRIMARY KEY,
  consents           JSONB NOT NULL,
  raw_retention_days INTEGER NOT NULL
);

-- 계정 연결 메타데이터만. 비밀번호·토큰 컬럼 없음.
CREATE TABLE service_connection (
  connection_id     TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL,
  connector_id      TEXT NOT NULL,
  auth_method       TEXT NOT NULL,
  account_label     TEXT NOT NULL,
  status            TEXT NOT NULL,
  scopes            JSONB NOT NULL,
  connected_at      TIMESTAMPTZ NOT NULL,
  expires_at        TIMESTAMPTZ,
  has_device_secret BOOLEAN NOT NULL,
  financial         BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX service_connection_user ON service_connection(user_id);

CREATE TABLE idempotency_key (
  key        TEXT PRIMARY KEY,
  status     INTEGER NOT NULL,
  body       JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`,
  },
  {
    version: 2,
    name: 'booking_inbox',
    sql: `
-- 예약 메일 전달 주소 (사용자당 하나). local_part = 주소의 @ 앞 무작위 부분 (로그인 비밀값 아님). 주소를 바꾸면 이전 주소로 온 메일은 받지 않는다.
CREATE TABLE inbound_address (
  user_id    TEXT PRIMARY KEY,
  local_part TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL
);

-- 전달받은 예약 메일에서 읽은 값 (사이트·예약 번호·날짜·금액). 메일 본문·첨부는 저장하지 않는다.
-- booking = { booking: 예약 값 | null, forwardingCode: Gmail 자동 전달 확인 코드 | null }. 사용자가 앱에서 추가하거나 버리면 지운다.
CREATE TABLE inbox_item (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL,
  booking     JSONB NOT NULL
);
CREATE INDEX inbox_item_user ON inbox_item(user_id, received_at DESC);
`,
  },
  {
    version: 3,
    name: 'social_login_account_recovery',
    sql: `
-- 소셜 로그인으로만 가입하면 이메일·비밀번호가 없을 수 있다 (UNIQUE는 NULL 여러 개를 허용)
ALTER TABLE app_user ALTER COLUMN email DROP NOT NULL;
ALTER TABLE app_user ALTER COLUMN password_hash DROP NOT NULL;

-- 제공자가 확인한 이메일 (보여주기용). 제공자 토큰은 저장하지 않는다.
ALTER TABLE auth_identity ADD COLUMN email TEXT;
CREATE INDEX auth_identity_user ON auth_identity(user_id);

-- 비밀번호 재설정 코드 (사용자당 하나, 15분, 5번 틀리면 지움). 코드 원문은 저장하지 않는다.
CREATE TABLE account_recovery (
  user_id    TEXT PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL
);
`,
  },
  {
    version: 4,
    name: 'user_docs_trip_recap',
    sql: `
-- 사용자별 작은 문서: 여행 돌아보기(kind='recap', doc_key=여행 id), 내 다음 여행 계획 설정(kind='plan-prefs', doc_key='me').
-- 돌아보기의 사진은 휴대폰에만 두고 여기 저장하지 않는다. 익명 통계는 body.shareAnonymous=true인 문서의 anon 값(장소·분류·시간대·결과·이유)만 집계한다.
CREATE TABLE user_doc (
  user_id    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  doc_key    TEXT NOT NULL,
  body       JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, kind, doc_key)
);
CREATE INDEX user_doc_kind ON user_doc(kind);
`,
  },
  {
    version: 5,
    name: 'admin_action',
    sql: `
-- 운영자가 이메일 요청으로 지운 기록. 개인정보(이메일·이름·사용자 id)는 적지 않고 무엇을 몇 건 지웠는지만 남긴다.
CREATE TABLE admin_action (
  id         TEXT PRIMARY KEY,
  scope      JSONB NOT NULL,
  status     TEXT NOT NULL,
  counts     JSONB,
  created_at TIMESTAMPTZ NOT NULL
);
`,
  },
];
