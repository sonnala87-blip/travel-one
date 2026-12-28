import { buildApp } from './app.js';
import { PostgresStore, fromPgPool, fromPglite } from './pgStore.js';
import { mailerFromEnv } from './mailer.js';
import type { Store } from './store.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const production = process.env.NODE_ENV === 'production';

/**
 * 저장소 고르기
 * - DATABASE_URL이 있으면 PostgreSQL (운영·스테이징)
 * - 없으면 개발용 내장 PostgreSQL(PGlite)을 ./.data/pg 폴더에 저장 (설치 없이 재시작해도 데이터 유지)
 */
async function createStore(): Promise<Store> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? 10), ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined, connectionTimeoutMillis: 15_000 });
    // 쉬던 DB(Neon 등)가 놀고 있는 연결을 끊어도 서버가 죽지 않게 한다. 다음 요청 때 새로 연결한다
    pool.on('error', (e) => console.error('DB 연결이 끊겼습니다 (다시 연결함):', (e as { code?: string }).code ?? e.name));
    return new PostgresStore(fromPgPool(pool));
  }
  if (production) throw new Error('운영 모드에서는 DATABASE_URL이 필요합니다');
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR ?? './.data/pg';
  return new PostgresStore(fromPglite((await PGlite.create(dir)) as never));
}

const mailer = mailerFromEnv(process.env);
const app = buildApp({ logger: true, store: await createStore(), mailer });
if (production && !mailer) app.log.warn('메일 설정이 없어 비밀번호 재설정 메일을 보낼 수 없습니다');
app
  .listen({ port, host })
  .then(() => app.log.info(`저장소: ${process.env.DATABASE_URL ? 'PostgreSQL' : '개발용 내장 PostgreSQL (.data/pg)'}`))
  .catch((err) => {
    app.log.error(err);
    process.exit(1);
  });

for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, () => {
    app.close().then(() => process.exit(0));
  });
