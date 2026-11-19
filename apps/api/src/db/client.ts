import pg from 'pg';

/** Resultado mínimo común entre `pg` y PGlite. */
export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  /** Ejecuta SQL de varias sentencias sin parámetros (migraciones). */
  exec(sql: string): Promise<void>;
}

export interface Database extends Queryable {
  readonly driver: 'postgres' | 'pglite';
  /** Ejecuta `fn` en una transacción. Si `fn` lanza, se hace ROLLBACK. */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// OIDs de PostgreSQL
const OID = { INT8: 20, NUMERIC: 1700, DATE: 1082 } as const;

// ───────────── PostgreSQL (producción) ─────────────
export function createPostgresDatabase(connectionString: string): Database {
  const types = {
    getTypeParser: ((oid: number, format?: 'text' | 'binary') => {
      if (oid === OID.NUMERIC || oid === OID.INT8) return (v: string) => (v === null ? null : Number(v));
      if (oid === OID.DATE) return (v: string) => v; // AAAA-MM-DD sin conversión de zona horaria
      return pg.types.getTypeParser(oid, format);
    }) as typeof pg.types.getTypeParser,
  };
  const pool = new pg.Pool({ connectionString, max: 10, types });

  const wrap = (client: pg.Pool | pg.PoolClient): Queryable => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await client.query(sql, params);
      return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 };
    },
    async exec(sql: string) {
      await client.query(sql);
    },
  });

  return {
    driver: 'postgres',
    ...wrap(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrap(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

// ───────────── PGlite (desarrollo sin Docker y pruebas) ─────────────
export async function createPgliteDatabase(dataDir?: string): Promise<Database> {
  const { PGlite, types } = await import('@electric-sql/pglite');
  const db = await PGlite.create({
    ...(dataDir ? { dataDir } : {}),
    parsers: {
      [types.NUMERIC]: (v: string) => Number(v),
      [types.INT8]: (v: string) => Number(v),
      [types.DATE]: (v: string) => v,
    },
  });

  type Pq = Pick<typeof db, 'query' | 'exec'>;
  const wrap = (q: Pq): Queryable => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await q.query<T>(sql, params);
      return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
    },
    async exec(sql: string) {
      await q.exec(sql);
    },
  });

  return {
    driver: 'pglite',
    ...wrap(db),
    transaction: (fn) => db.transaction((tx) => fn(wrap(tx))),
    close: () => db.close(),
  };
}

export async function createDatabase(opts: { databaseUrl?: string; pgliteDir?: string }): Promise<Database> {
  if (opts.databaseUrl) return createPostgresDatabase(opts.databaseUrl);
  return createPgliteDatabase(opts.pgliteDir);
}
