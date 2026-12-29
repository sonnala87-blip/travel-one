/**
 * PostgreSQL 저장소. node-postgres(pg) Pool이나 PGlite(테스트용 내장 Postgres) 어느 쪽이든 받는다.
 */
import type { Transaction } from '@travel-one/core';
import { MIGRATIONS } from './migrations.js';
import {
  EmailTakenError,
  IdentityTakenError,
  StoreConflictError,
  type IdentityRecord,
  type PasswordResetRecord,
  type SocialProvider,
  type CommitBatch,
  type ConnectionRecord,
  type InboxAddressRecord,
  type InboxItemRecord,
  type AdminActionRecord,
  type UserDocRecord,
  type LoadedState,
  type PersistedTrip,
  type SessionRecord,
  type Store,
  type UserRecord,
  type UserSettings,
} from './store.js';

export interface Queryable {
  query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** 연결 하나를 빌려 트랜잭션을 돌릴 수 있는 DB. */
export interface Db extends Queryable {
  transaction<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  end(): Promise<void>;
}

/** node-postgres Pool → Db */
export function fromPgPool(pool: {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
  connect: () => Promise<{ query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>; release: (err?: Error) => void }>;
  end: () => Promise<void>;
}): Db {
  return {
    query: (sql, params) => pool.query(sql, params) as never,
    async transaction(fn) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const out = await fn({ query: (sql, params) => c.query(sql, params) as never });
        await c.query('COMMIT');
        c.release();
        return out;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        c.release(e as Error);
        throw e;
      }
    },
    end: () => pool.end(),
  };
}

/** PGlite → Db (테스트·로컬 체험용) */
export function fromPglite(pg: {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;
  exec: (sql: string) => Promise<unknown>;
  transaction: <T>(fn: (tx: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
}): Db {
  return {
    query: (sql, params) => pg.query(sql, params) as never,
    transaction: (fn) => pg.transaction((tx) => fn({ query: (sql, params) => tx.query(sql, params) as never })),
    end: () => pg.close(),
  };
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
const isoOrNull = (v: unknown): string | null => (v == null ? null : iso(v));
const json = (v: unknown) => JSON.stringify(v);
/** pg는 JSONB를 객체로 돌려준다. 혹시 문자열이면 파싱. */
const parse = <T>(v: unknown): T => (typeof v === 'string' ? JSON.parse(v) : v) as T;

export class PostgresStore implements Store {
  readonly kind = 'postgres' as const;
  constructor(private readonly db: Db) {}

  async init(): Promise<void> {
    await this.db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const { rows } = await this.db.query<{ version: number }>('SELECT version FROM schema_migrations');
    const done = new Set(rows.map((r) => Number(r.version)));
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      await this.db.transaction(async (q) => {
        for (const stmt of m.sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await q.query(stmt);
        await q.query('INSERT INTO schema_migrations(version, name) VALUES ($1, $2)', [m.version, m.name]);
      });
    }
  }

  async load(): Promise<LoadedState> {
    // 멱등성 기록은 다시 보낸 요청을 알아보는 용도라 7일이면 충분하다
    await this.db.query("DELETE FROM idempotency_key WHERE created_at < now() - interval '7 days'");
    const trips = await this.db.query<{ id: string; state: unknown; version: number }>('SELECT id, state, version FROM trip ORDER BY id');
    const settings = await this.db.query<{ user_id: string; consents: unknown; raw_retention_days: number }>('SELECT * FROM user_settings');
    const conns = await this.db.query<Record<string, unknown>>('SELECT * FROM service_connection ORDER BY connected_at, connection_id');
    const byUser = new Map<string, UserSettings>();
    for (const s of settings.rows) byUser.set(s.user_id, { userId: s.user_id, consents: parse(s.consents), rawRetentionDays: Number(s.raw_retention_days), connections: [] });
    for (const c of conns.rows) {
      const u = String(c.user_id);
      const rec: ConnectionRecord = {
        connectionId: String(c.connection_id),
        userId: u,
        connectorId: String(c.connector_id),
        authMethod: c.auth_method as ConnectionRecord['authMethod'],
        accountLabel: String(c.account_label),
        status: c.status as ConnectionRecord['status'],
        scopes: parse(c.scopes),
        connectedAt: iso(c.connected_at),
        expiresAt: isoOrNull(c.expires_at),
        hasDeviceSecret: Boolean(c.has_device_secret),
        financial: Boolean(c.financial),
      };
      byUser.get(u)?.connections.push(rec);
    }
    return {
      trips: trips.rows.map((r) => ({ tripId: r.id, data: parse<PersistedTrip>(r.state), version: Number(r.version) })),
      settings: [...byUser.values()],
    };
  }

  async commit(batch: CommitBatch): Promise<Record<string, number>> {
    return this.db.transaction(async (q) => {
      const out: Record<string, number> = {};
      for (const t of batch.trips) {
        const trip = t.data.ledger.trip;
        const version = t.expectedVersion + 1;
        if (t.expectedVersion === 0) {
          const r = await q.query('INSERT INTO trip(id, name, base_currency, start_date, version, state) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING RETURNING id', [t.tripId, trip.name, trip.baseCurrency, trip.startDate, version, json(t.data)]);
          if (!r.rows.length) throw new StoreConflictError(t.tripId);
        } else {
          // 낙관적 잠금: 다른 인스턴스가 먼저 저장했으면 실패
          const r = await q.query('UPDATE trip SET name=$2, base_currency=$3, start_date=$4, version=$5, state=$6, updated_at=now() WHERE id=$1 AND version=$7 RETURNING id', [t.tripId, trip.name, trip.baseCurrency, trip.startDate, version, json(t.data), t.expectedVersion]);
          if (!r.rows.length) throw new StoreConflictError(t.tripId);
        }
        await q.query('DELETE FROM trip_member WHERE trip_id=$1', [t.tripId]);
        for (const m of trip.members) await q.query('INSERT INTO trip_member(trip_id, user_id, name) VALUES ($1,$2,$3)', [t.tripId, m.id, m.name]);
        if (t.removedTransactionIds.length) await q.query('DELETE FROM "transaction" WHERE trip_id=$1 AND transaction_id = ANY($2::text[])', [t.tripId, t.removedTransactionIds]);
        for (const tx of t.data.ledger.transactions) await upsertTx(q, tx);
        out[t.tripId] = version;
      }
      for (const s of batch.settings) {
        await q.query(
          'INSERT INTO user_settings(user_id, consents, raw_retention_days) VALUES ($1,$2,$3) ON CONFLICT (user_id) DO UPDATE SET consents=EXCLUDED.consents, raw_retention_days=EXCLUDED.raw_retention_days',
          [s.userId, json(s.consents), s.rawRetentionDays],
        );
        await q.query('DELETE FROM service_connection WHERE user_id=$1', [s.userId]);
        for (const c of s.connections)
          await q.query(
            'INSERT INTO service_connection(connection_id, user_id, connector_id, auth_method, account_label, status, scopes, connected_at, expires_at, has_device_secret, financial) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
            [c.connectionId, c.userId, c.connectorId, c.authMethod, c.accountLabel, c.status, json(c.scopes), c.connectedAt, c.expiresAt, c.hasDeviceSecret, c.financial ?? false],
          );
      }
      if (batch.idempotency) {
        const { key, status, body } = batch.idempotency;
        await q.query('INSERT INTO idempotency_key(key, status, body) VALUES ($1,$2,$3) ON CONFLICT (key) DO NOTHING', [key, status, json(body ?? null)]);
      }
      return out;
    });
  }

  async getIdempotency(key: string) {
    const { rows } = await this.db.query<{ status: number; body: unknown }>('SELECT status, body FROM idempotency_key WHERE key=$1', [key]);
    return rows[0] ? { status: Number(rows[0].status), body: parse(rows[0].body) } : null;
  }

  async createUser(u: UserRecord) {
    const r = await this.db.query('INSERT INTO app_user(id, email, name, password_hash, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (email) DO NOTHING RETURNING id', [u.id, u.email, u.name, u.passwordHash, u.createdAt]);
    if (!r.rows.length) throw new EmailTakenError();
  }

  private toUser(r: Record<string, unknown> | undefined): UserRecord | null {
    return r ? { id: String(r.id), email: (r.email as string | null) ?? null, name: String(r.name), passwordHash: (r.password_hash as string | null) ?? null, createdAt: iso(r.created_at) } : null;
  }
  async userByEmail(email: string) {
    return this.toUser((await this.db.query('SELECT * FROM app_user WHERE email=$1', [email])).rows[0]);
  }
  async userById(id: string) {
    return this.toUser((await this.db.query('SELECT * FROM app_user WHERE id=$1', [id])).rows[0]);
  }

  async createSession(s: SessionRecord) {
    await this.db.query('INSERT INTO auth_session(id, user_id, refresh_hash, created_at, expires_at, revoked_at, replaced_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [s.id, s.userId, s.refreshHash, s.createdAt, s.expiresAt, s.revokedAt, s.replacedBy]);
  }
  async sessionByRefreshHash(hash: string) {
    const r = (await this.db.query('SELECT * FROM auth_session WHERE refresh_hash=$1', [hash])).rows[0];
    return r
      ? { id: String(r.id), userId: String(r.user_id), refreshHash: String(r.refresh_hash), createdAt: iso(r.created_at), expiresAt: iso(r.expires_at), revokedAt: isoOrNull(r.revoked_at), replacedBy: (r.replaced_by as string | null) ?? null }
      : null;
  }
  async revokeSession(id: string, at: string, replacedBy?: string) {
    await this.db.query('UPDATE auth_session SET revoked_at=$2, replaced_by=$3 WHERE id=$1 AND revoked_at IS NULL', [id, at, replacedBy ?? null]);
  }
  async revokeUserSessions(userId: string, at: string) {
    return (await this.db.query('UPDATE auth_session SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL RETURNING id', [userId, at])).rows.length;
  }

  async setPassword(userId: string, passwordHash: string) {
    await this.db.query('UPDATE app_user SET password_hash=$2 WHERE id=$1', [userId, passwordHash]);
  }

  private toIdentity(r: Record<string, unknown> | undefined): IdentityRecord | null {
    return r ? { provider: String(r.provider) as SocialProvider, subject: String(r.subject), userId: String(r.user_id), email: (r.email as string | null) ?? null, createdAt: iso(r.created_at) } : null;
  }
  async identity(provider: SocialProvider, subject: string) {
    return this.toIdentity((await this.db.query('SELECT * FROM auth_identity WHERE provider=$1 AND subject=$2', [provider, subject])).rows[0]);
  }
  async addIdentity(rec: IdentityRecord) {
    const r = await this.db.query('INSERT INTO auth_identity(provider, subject, user_id, email, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING subject', [rec.provider, rec.subject, rec.userId, rec.email, rec.createdAt]);
    if (!r.rows.length) throw new IdentityTakenError();
  }
  async identitiesOf(userId: string) {
    return (await this.db.query('SELECT * FROM auth_identity WHERE user_id=$1 ORDER BY created_at', [userId])).rows.map((r) => this.toIdentity(r)!);
  }
  async removeIdentity(userId: string, provider: SocialProvider) {
    return (await this.db.query('DELETE FROM auth_identity WHERE user_id=$1 AND provider=$2 RETURNING subject', [userId, provider])).rows.length > 0;
  }

  async passwordReset(userId: string) {
    const r = (await this.db.query('SELECT * FROM account_recovery WHERE user_id=$1', [userId])).rows[0];
    return r ? { userId: String(r.user_id), codeHash: String(r.code_hash), expiresAt: iso(r.expires_at), attempts: Number(r.attempts), createdAt: iso(r.created_at) } : null;
  }
  async setPasswordReset(userId: string, rec: PasswordResetRecord | null) {
    if (!rec) await this.db.query('DELETE FROM account_recovery WHERE user_id=$1', [userId]);
    else
      await this.db.query(
        'INSERT INTO account_recovery(user_id, code_hash, expires_at, attempts, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id) DO UPDATE SET code_hash=EXCLUDED.code_hash, expires_at=EXCLUDED.expires_at, attempts=EXCLUDED.attempts, created_at=EXCLUDED.created_at',
        [userId, rec.codeHash, rec.expiresAt, rec.attempts, rec.createdAt],
      );
  }

  private toDoc(r: Record<string, unknown>): UserDocRecord {
    return { userId: String(r.user_id), kind: String(r.kind), key: String(r.doc_key), body: parse<unknown>(r.body), updatedAt: iso(r.updated_at) };
  }
  async userDoc(userId: string, kind: string, key: string) {
    const r = (await this.db.query('SELECT * FROM user_doc WHERE user_id=$1 AND kind=$2 AND doc_key=$3', [userId, kind, key])).rows[0];
    return r ? this.toDoc(r) : null;
  }
  async deleteUser(userId: string, tripIds: string[]) {
    await this.db.transaction(async (q) => {
      // 로그인·세션·복구 코드는 app_user를 지우면 함께 지워진다 (ON DELETE CASCADE)
      for (const sql of [
        'DELETE FROM user_doc WHERE user_id=$1',
        'DELETE FROM inbox_item WHERE user_id=$1',
        'DELETE FROM inbound_address WHERE user_id=$1',
        'DELETE FROM service_connection WHERE user_id=$1',
        'DELETE FROM user_settings WHERE user_id=$1',
        'DELETE FROM trip_member WHERE user_id=$1',
        'DELETE FROM app_user WHERE id=$1',
      ])
        await q.query(sql, [userId]);
      // 멱등성 기록에는 지난 응답 본문이 남아 있다
      await q.query("DELETE FROM idempotency_key WHERE starts_with(key, $1::text || ':')", [userId]);
      if (tripIds.length) await q.query('DELETE FROM trip WHERE id = ANY($1::text[])', [tripIds]);
    });
  }

  async deleteTrips(tripIds: string[]) {
    return (await this.db.query('DELETE FROM trip WHERE id = ANY($1::text[]) RETURNING id', [tripIds])).rows.length;
  }
  async deleteInbox(userId: string) {
    return this.db.transaction(async (q) => {
      await q.query('DELETE FROM inbound_address WHERE user_id=$1', [userId]);
      return (await q.query('DELETE FROM inbox_item WHERE user_id=$1 RETURNING id', [userId])).rows.length;
    });
  }
  async deleteUserDocs(userId: string) {
    return (await this.db.query('DELETE FROM user_doc WHERE user_id=$1 RETURNING doc_key', [userId])).rows.length;
  }
  async countUserDocs(userId: string) {
    return Number((await this.db.query<{ n: unknown }>('SELECT count(*) AS n FROM user_doc WHERE user_id=$1', [userId])).rows[0].n);
  }
  async putAdminAction(a: AdminActionRecord) {
    await this.db.query('INSERT INTO admin_action(id, scope, status, counts, created_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status, counts=EXCLUDED.counts', [a.id, json(a.scope), a.status, a.counts ? json(a.counts) : null, a.createdAt]);
  }
  async adminActions() {
    const { rows } = await this.db.query('SELECT * FROM admin_action ORDER BY created_at DESC LIMIT 100');
    return rows.map((r) => ({ id: String(r.id), scope: parse<string[]>(r.scope), status: r.status as AdminActionRecord['status'], counts: r.counts == null ? null : parse<Record<string, number>>(r.counts), createdAt: iso(r.created_at) }));
  }

  async putUserDoc(d: UserDocRecord) {
    await this.db.query('INSERT INTO user_doc(user_id, kind, doc_key, body, updated_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id, kind, doc_key) DO UPDATE SET body=EXCLUDED.body, updated_at=EXCLUDED.updated_at', [d.userId, d.kind, d.key, json(d.body), d.updatedAt]);
  }
  async userDocsOfKind(kind: string) {
    return (await this.db.query('SELECT * FROM user_doc WHERE kind=$1', [kind])).rows.map((r) => this.toDoc(r));
  }

  private toAddr(r: Record<string, unknown> | undefined): InboxAddressRecord | null {
    return r ? { userId: String(r.user_id), token: String(r.local_part), createdAt: iso(r.created_at) } : null;
  }
  async inboxAddress(userId: string) {
    return this.toAddr((await this.db.query('SELECT * FROM inbound_address WHERE user_id=$1', [userId])).rows[0]);
  }
  async inboxAddressByToken(token: string) {
    return this.toAddr((await this.db.query('SELECT * FROM inbound_address WHERE local_part=$1', [token])).rows[0]);
  }
  async setInboxAddress(userId: string, rec: InboxAddressRecord | null) {
    if (!rec) await this.db.query('DELETE FROM inbound_address WHERE user_id=$1', [userId]);
    else await this.db.query('INSERT INTO inbound_address(user_id, local_part, created_at) VALUES ($1,$2,$3) ON CONFLICT (user_id) DO UPDATE SET local_part=EXCLUDED.local_part, created_at=EXCLUDED.created_at', [userId, rec.token, rec.createdAt]);
  }
  async addInboxItem(item: InboxItemRecord, max: number) {
    await this.db.transaction(async (q) => {
      await q.query('INSERT INTO inbox_item(id, user_id, received_at, booking) VALUES ($1,$2,$3,$4)', [item.id, item.userId, item.receivedAt, json({ booking: item.booking ?? null, forwardingCode: item.forwardingCode ?? null })]);
      await q.query('DELETE FROM inbox_item WHERE user_id=$1 AND id NOT IN (SELECT id FROM inbox_item WHERE user_id=$1 ORDER BY received_at DESC LIMIT $2)', [item.userId, max]);
    });
  }
  async inboxItems(userId: string) {
    const { rows } = await this.db.query('SELECT * FROM inbox_item WHERE user_id=$1 ORDER BY received_at DESC', [userId]);
    return rows.map((r) => {
      const v = parse<{ booking: InboxItemRecord['booking'] | null; forwardingCode: string | null }>(r.booking);
      return { id: String(r.id), userId: String(r.user_id), receivedAt: iso(r.received_at), ...(v.booking ? { booking: v.booking } : {}), ...(v.forwardingCode ? { forwardingCode: v.forwardingCode } : {}) };
    });
  }
  async removeInboxItem(userId: string, id: string) {
    return (await this.db.query('DELETE FROM inbox_item WHERE user_id=$1 AND id=$2 RETURNING id', [userId, id])).rows.length > 0;
  }
  async close() {
    await this.db.end();
  }
}

async function upsertTx(q: Queryable, t: Transaction) {
  await q.query(
    `INSERT INTO "transaction"(transaction_id, trip_id, user_id, payment_source, external_transaction_id, merchant_name, transaction_date, original_currency, original_amount,
       exchange_rate, estimated_base_amount, confirmed_base_amount, transaction_fee, payment_method, masked_card_identifier, payment_status, transaction_type,
       shared_expense_flag, budget_inclusion_flag, deleted_at, version, doc)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
     ON CONFLICT (transaction_id) DO UPDATE SET
       user_id=EXCLUDED.user_id, payment_source=EXCLUDED.payment_source, external_transaction_id=EXCLUDED.external_transaction_id, merchant_name=EXCLUDED.merchant_name,
       transaction_date=EXCLUDED.transaction_date, original_currency=EXCLUDED.original_currency, original_amount=EXCLUDED.original_amount, exchange_rate=EXCLUDED.exchange_rate,
       estimated_base_amount=EXCLUDED.estimated_base_amount, confirmed_base_amount=EXCLUDED.confirmed_base_amount, transaction_fee=EXCLUDED.transaction_fee,
       payment_method=EXCLUDED.payment_method, masked_card_identifier=EXCLUDED.masked_card_identifier, payment_status=EXCLUDED.payment_status,
       transaction_type=EXCLUDED.transaction_type, shared_expense_flag=EXCLUDED.shared_expense_flag, budget_inclusion_flag=EXCLUDED.budget_inclusion_flag,
       deleted_at=EXCLUDED.deleted_at, version=EXCLUDED.version, doc=EXCLUDED.doc
     WHERE "transaction".version <> EXCLUDED.version OR "transaction".doc <> EXCLUDED.doc`,
    [
      t.transactionId,
      t.tripId,
      t.userId,
      t.paymentSource,
      t.externalTransactionId,
      t.override?.merchantName ?? t.merchantName,
      t.override?.transactionDate ?? t.transactionDate,
      t.originalCurrency,
      t.originalAmount,
      t.exchangeRate,
      t.estimatedBaseAmount,
      t.confirmedBaseAmount,
      t.transactionFee,
      t.paymentMethod,
      t.maskedCardIdentifier,
      t.paymentStatus,
      t.transactionType,
      t.override?.shared ?? t.sharedExpenseFlag,
      t.override?.budgetInclusion ?? t.budgetInclusionFlag,
      t.deletedAt,
      t.version,
      JSON.stringify(t),
    ],
  );
}
