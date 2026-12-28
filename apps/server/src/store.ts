/**
 * 서버 저장소 추상화.
 *
 * 서버는 요청을 메모리의 원장(TripLedger)으로 처리하고, 쓰기 요청이 성공하면 응답을 보내기 전에
 * 바뀐 것을 한 번의 commit()으로 저장한다 (write-through). 시작할 때 load()로 전부 되살린다.
 * - MemoryStore: 테스트·로컬 개발용 (같은 인스턴스로 앱을 다시 만들면 재시작을 흉내 낼 수 있다)
 * - PostgresStore (pgStore.ts): 운영용
 *
 * 비밀번호·카드사 토큰 같은 계정 연결 비밀값은 어디에도 저장하지 않는다 (기기 보안 저장소에만 있음).
 * 로그인 비밀번호는 scrypt 해시, 리프레시 토큰은 SHA-256 해시만 저장한다.
 */
import type { ConsentSettings, LedgerState, ParsedBookingEmail, ReplanProposal, ServiceConnection } from '@travel-one/core';

export interface PersistedTrip {
  ledger: LedgerState;
  changeSeq: number;
  changes: Array<{ seq: number; transactionId: string }>;
  paidTransfers: Array<{ from: string; to: string; amount: number; at: string; by: string }>;
  proposals: Array<{ id: string; proposal: ReplanProposal; status: 'open' | 'applied' | 'rejected' }>;
  /** 초대 코드로 들어온 실제 사용자 (휴대폰에서 옛 상태를 올려도 빠지지 않게). */
  joined?: string[];
  invites?: InviteRecord[];
}

export interface InviteRecord {
  code: string;
  /** 이 코드로 들어오면 대신할 동행자 자리 (이름만 적어 둔 동행자). 없으면 새 동행자로 추가. */
  memberId: string | null;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedBy: string | null;
}

export type ConnectionRecord = Omit<ServiceConnection, 'secretRef'> & { hasDeviceSecret: boolean; financial?: boolean };

export interface UserSettings {
  userId: string;
  consents: ConsentSettings;
  rawRetentionDays: number;
  connections: ConnectionRecord[];
}

export interface UserRecord {
  id: string;
  /** 소문자로 정규화한 이메일. 소셜 로그인으로만 가입해 이메일을 받지 못했으면 null. */
  email: string | null;
  name: string;
  /** scrypt$N$r$p$salt$hash. 소셜 로그인으로만 가입했으면 null. */
  passwordHash: string | null;
  createdAt: string;
}

export type SocialProvider = 'kakao' | 'apple' | 'google';

/** 소셜 로그인 연결 (제공자의 사용자 번호 → 우리 사용자). 제공자 토큰은 저장하지 않는다. */
export interface IdentityRecord {
  provider: SocialProvider;
  /** 제공자가 준 사용자 번호 (카카오 회원번호, 애플·구글 sub). */
  subject: string;
  userId: string;
  /** 제공자가 확인한 이메일 (있으면, 보여주기용). */
  email: string | null;
  createdAt: string;
}

/** 비밀번호 재설정 코드 (사용자당 하나). 코드 원문은 저장하지 않는다. */
export interface PasswordResetRecord {
  userId: string;
  codeHash: string;
  expiresAt: string;
  attempts: number;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  /** 리프레시 토큰의 SHA-256 (원문은 저장하지 않음). */
  refreshHash: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  /** 토큰 교체(rotation) 때 이 세션을 대신한 새 세션. */
  replacedBy: string | null;
}

/** 예약 메일 전달 주소. token이 주소의 앞부분 (t-<token>@도메인). */
export interface InboxAddressRecord {
  userId: string;
  token: string;
  createdAt: string;
}

/** 전달받은 예약 메일에서 읽은 값. 메일 본문은 저장하지 않는다. */
export interface InboxItemRecord {
  id: string;
  userId: string;
  receivedAt: string;
  /** 예약 메일에서 읽은 값. */
  booking?: ParsedBookingEmail;
  /** Gmail 자동 전달을 켤 때 Gmail이 보내는 확인 코드 (사용자가 Gmail 설정에 입력). */
  forwardingCode?: string;
}

export interface CommitBatch {
  trips: Array<{ tripId: string; data: PersistedTrip; expectedVersion: number; removedTransactionIds: string[] }>;
  settings: UserSettings[];
  idempotency?: { key: string; status: number; body: unknown };
}

export interface LoadedState {
  trips: Array<{ tripId: string; data: PersistedTrip; version: number }>;
  settings: UserSettings[];
}

/** 다른 서버 인스턴스가 먼저 같은 여행을 저장했을 때. */
export class StoreConflictError extends Error {
  constructor(readonly tripId: string) {
    super(`여행 ${tripId}이(가) 다른 곳에서 먼저 저장되었습니다`);
  }
}

export class EmailTakenError extends Error {
  constructor() {
    super('이미 가입한 이메일입니다');
  }
}

export class IdentityTakenError extends Error {
  constructor() {
    super('이미 다른 계정에 연결된 로그인입니다');
  }
}

export interface Store {
  readonly kind: 'memory' | 'postgres';
  init(): Promise<void>;
  load(): Promise<LoadedState>;
  /** 한 트랜잭션으로 저장. 반환: 여행별 새 version. */
  commit(batch: CommitBatch): Promise<Record<string, number>>;
  getIdempotency(key: string): Promise<{ status: number; body: unknown } | null>;

  createUser(u: UserRecord): Promise<void>;
  userByEmail(email: string): Promise<UserRecord | null>;
  userById(id: string): Promise<UserRecord | null>;
  createSession(s: SessionRecord): Promise<void>;
  sessionByRefreshHash(hash: string): Promise<SessionRecord | null>;
  /** 세션 폐기. replacedBy를 주면 토큰 교체로 표시. */
  revokeSession(id: string, at: string, replacedBy?: string): Promise<void>;
  revokeUserSessions(userId: string, at: string): Promise<number>;
  setPassword(userId: string, passwordHash: string): Promise<void>;

  identity(provider: SocialProvider, subject: string): Promise<IdentityRecord | null>;
  /** 이미 있으면 IdentityTakenError. */
  addIdentity(rec: IdentityRecord): Promise<void>;
  identitiesOf(userId: string): Promise<IdentityRecord[]>;
  removeIdentity(userId: string, provider: SocialProvider): Promise<boolean>;

  passwordReset(userId: string): Promise<PasswordResetRecord | null>;
  /** null이면 지운다. */
  setPasswordReset(userId: string, rec: PasswordResetRecord | null): Promise<void>;

  inboxAddress(userId: string): Promise<InboxAddressRecord | null>;
  inboxAddressByToken(token: string): Promise<InboxAddressRecord | null>;
  /** 사용자의 주소를 새로 만들거나 바꾼다 (이전 주소는 더 이상 받지 않음). null이면 끈다. */
  setInboxAddress(userId: string, rec: InboxAddressRecord | null): Promise<void>;
  /** 사용자별 최근 max개만 남긴다. */
  addInboxItem(item: InboxItemRecord, max: number): Promise<void>;
  inboxItems(userId: string): Promise<InboxItemRecord[]>;
  removeInboxItem(userId: string, id: string): Promise<boolean>;

  /** 사용자별 작은 문서 (여행 돌아보기 kind='recap' key=tripId, 내 계획 설정 kind='plan-prefs' key='me'). */
  userDoc(userId: string, kind: string, key: string): Promise<UserDocRecord | null>;
  putUserDoc(doc: UserDocRecord): Promise<void>;
  /** 같은 종류 문서 모두 (집계용). */
  userDocsOfKind(kind: string): Promise<UserDocRecord[]>;
  /** 계정 삭제: 사용자와 그 사용자 데이터 전부, 그리고 혼자 쓰던 여행(tripIds)을 지운다. */
  deleteUser(userId: string, tripIds: string[]): Promise<void>;
  /** 일부 삭제: 여행만 / 예약 메일 주소와 받은 예약 / 돌아보기·계획 설정. 반환: 지운 건수. */
  deleteTrips(tripIds: string[]): Promise<number>;
  deleteInbox(userId: string): Promise<number>;
  deleteUserDocs(userId: string): Promise<number>;
  countUserDocs(userId: string): Promise<number>;

  /** 운영자 삭제 기록 (같은 id면 덮어쓴다). 개인정보는 넣지 않는다. */
  putAdminAction(a: AdminActionRecord): Promise<void>;
  /** 최근 100건. */
  adminActions(): Promise<AdminActionRecord[]>;
  close(): Promise<void>;
}

export interface AdminActionRecord {
  id: string;
  /** 'account' 또는 일부 삭제 항목 이름들. */
  scope: string[];
  /** started로 남아 있으면 지우다가 실패한 것이니 다시 실행한다. */
  status: 'started' | 'done';
  counts: Record<string, number> | null;
  createdAt: string;
}

export interface UserDocRecord {
  userId: string;
  kind: string;
  key: string;
  body: unknown;
  updatedAt: string;
}

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export class MemoryStore implements Store {
  readonly kind = 'memory' as const;
  private trips = new Map<string, { data: PersistedTrip; version: number }>();
  private settings = new Map<string, UserSettings>();
  private idem = new Map<string, { status: number; body: unknown }>();
  private users = new Map<string, UserRecord>();
  private sessions = new Map<string, SessionRecord>();
  private inboxAddrs = new Map<string, InboxAddressRecord>();
  private inbox: InboxItemRecord[] = [];
  private identities: IdentityRecord[] = [];
  private resets = new Map<string, PasswordResetRecord>();
  private docs = new Map<string, UserDocRecord>();
  private actions = new Map<string, AdminActionRecord>();
  /** 테스트용: 다음 commit을 실패시킨다. */
  failNextCommit = false;

  async init(): Promise<void> {}

  async load(): Promise<LoadedState> {
    return {
      trips: [...this.trips].map(([tripId, v]) => ({ tripId, data: clone(v.data), version: v.version })),
      settings: [...this.settings.values()].map(clone),
    };
  }

  async commit(batch: CommitBatch): Promise<Record<string, number>> {
    if (this.failNextCommit) {
      this.failNextCommit = false;
      throw new Error('저장 실패 (테스트)');
    }
    for (const t of batch.trips) {
      const cur = this.trips.get(t.tripId);
      if ((cur?.version ?? 0) !== t.expectedVersion) throw new StoreConflictError(t.tripId);
    }
    const out: Record<string, number> = {};
    for (const t of batch.trips) {
      const version = t.expectedVersion + 1;
      this.trips.set(t.tripId, { data: clone(t.data), version });
      out[t.tripId] = version;
    }
    for (const s of batch.settings) this.settings.set(s.userId, clone(s));
    if (batch.idempotency) this.idem.set(batch.idempotency.key, clone({ status: batch.idempotency.status, body: batch.idempotency.body }));
    return out;
  }

  async getIdempotency(key: string) {
    return clone(this.idem.get(key) ?? null);
  }

  async createUser(u: UserRecord) {
    if (u.email && [...this.users.values()].some((x) => x.email === u.email)) throw new EmailTakenError();
    this.users.set(u.id, clone(u));
  }
  async userByEmail(email: string) {
    return clone([...this.users.values()].find((u) => u.email === email) ?? null);
  }
  async userById(id: string) {
    return clone(this.users.get(id) ?? null);
  }
  async createSession(s: SessionRecord) {
    this.sessions.set(s.id, clone(s));
  }
  async sessionByRefreshHash(hash: string) {
    return clone([...this.sessions.values()].find((s) => s.refreshHash === hash) ?? null);
  }
  async revokeSession(id: string, at: string, replacedBy?: string) {
    const s = this.sessions.get(id);
    if (s && !s.revokedAt) {
      s.revokedAt = at;
      s.replacedBy = replacedBy ?? null;
    }
  }
  async revokeUserSessions(userId: string, at: string) {
    let n = 0;
    for (const s of this.sessions.values())
      if (s.userId === userId && !s.revokedAt) {
        s.revokedAt = at;
        n++;
      }
    return n;
  }
  async setPassword(userId: string, passwordHash: string) {
    const u = this.users.get(userId);
    if (u) u.passwordHash = passwordHash;
  }
  async identity(provider: SocialProvider, subject: string) {
    return clone(this.identities.find((i) => i.provider === provider && i.subject === subject) ?? null);
  }
  async addIdentity(rec: IdentityRecord) {
    if (this.identities.some((i) => i.provider === rec.provider && i.subject === rec.subject)) throw new IdentityTakenError();
    this.identities.push(clone(rec));
  }
  async identitiesOf(userId: string) {
    return this.identities.filter((i) => i.userId === userId).map(clone);
  }
  async removeIdentity(userId: string, provider: SocialProvider) {
    const n = this.identities.length;
    this.identities = this.identities.filter((i) => !(i.userId === userId && i.provider === provider));
    return this.identities.length < n;
  }
  async passwordReset(userId: string) {
    return clone(this.resets.get(userId) ?? null);
  }
  async setPasswordReset(userId: string, rec: PasswordResetRecord | null) {
    if (rec) this.resets.set(userId, clone(rec));
    else this.resets.delete(userId);
  }
  async inboxAddress(userId: string) {
    return clone(this.inboxAddrs.get(userId) ?? null);
  }
  async inboxAddressByToken(token: string) {
    return clone([...this.inboxAddrs.values()].find((a) => a.token === token) ?? null);
  }
  async setInboxAddress(userId: string, rec: InboxAddressRecord | null) {
    if (rec) this.inboxAddrs.set(userId, clone(rec));
    else this.inboxAddrs.delete(userId);
  }
  async addInboxItem(item: InboxItemRecord, max: number) {
    this.inbox.push(clone(item));
    const mine = this.inbox.filter((x) => x.userId === item.userId).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    const drop = new Set(mine.slice(max).map((x) => x.id));
    this.inbox = this.inbox.filter((x) => !drop.has(x.id));
  }
  async inboxItems(userId: string) {
    return this.inbox.filter((x) => x.userId === userId).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).map(clone);
  }
  async removeInboxItem(userId: string, id: string) {
    const n = this.inbox.length;
    this.inbox = this.inbox.filter((x) => !(x.userId === userId && x.id === id));
    return this.inbox.length < n;
  }
  async userDoc(userId: string, kind: string, key: string) {
    return clone(this.docs.get(`${userId}|${kind}|${key}`) ?? null);
  }
  async deleteUser(userId: string, tripIds: string[]) {
    this.users.delete(userId);
    for (const [k, v] of this.sessions) if (v.userId === userId) this.sessions.delete(k);
    this.identities = this.identities.filter((i) => i.userId !== userId);
    this.resets.delete(userId);
    this.inboxAddrs.delete(userId);
    this.inbox = this.inbox.filter((i) => i.userId !== userId);
    for (const [k, d] of this.docs) if (d.userId === userId) this.docs.delete(k);
    this.settings.delete(userId);
    for (const k of [...this.idem.keys()]) if (k.startsWith(`${userId}:`)) this.idem.delete(k);
    for (const id of tripIds) this.trips.delete(id);
  }

  async deleteTrips(tripIds: string[]) {
    return tripIds.filter((id) => this.trips.delete(id)).length;
  }
  async deleteInbox(userId: string) {
    const n = this.inbox.length;
    this.inbox = this.inbox.filter((i) => i.userId !== userId);
    this.inboxAddrs.delete(userId);
    return n - this.inbox.length;
  }
  async deleteUserDocs(userId: string) {
    const mine = [...this.docs].filter(([, d]) => d.userId === userId);
    for (const [k] of mine) this.docs.delete(k);
    return mine.length;
  }
  async countUserDocs(userId: string) {
    return [...this.docs.values()].filter((d) => d.userId === userId).length;
  }
  async putAdminAction(a: AdminActionRecord) {
    this.actions.set(a.id, clone(a));
  }
  async adminActions() {
    return [...this.actions.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100).map(clone);
  }

  async putUserDoc(doc: UserDocRecord) {
    this.docs.set(`${doc.userId}|${doc.kind}|${doc.key}`, clone(doc));
  }
  async userDocsOfKind(kind: string) {
    return [...this.docs.values()].filter((d) => d.kind === kind).map(clone);
  }
  async close() {}
}
