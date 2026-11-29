import { buildApp } from './app.js';
import { PostgresStore, fromPgPool, fromPglite } from './pgStore.js';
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
    const pool = new pg.Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? 10), ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined });
    return new PostgresStore(fromPgPool(pool));
  }
  if (production) throw new Error('운영 모드에서는 DATABASE_URL이 필요합니다');
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR ?? './.data/pg';
  return new PostgresStore(fromPglite((await PGlite.create(dir)) as never));
}

const app = buildApp({ logger: true, store: await createStore() });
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
