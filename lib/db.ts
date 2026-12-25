// Saved papers, in Neon Postgres. Server only.
import { createHash, randomBytes } from "node:crypto";
import { attachDatabasePool } from "@vercel/functions";
import { cookies } from "next/headers";
import pg from "pg";

export class DbError extends Error {}

const MAX_PAPERS = 200;
const COOKIE = "lettera_owner";
const shared = globalThis as { letteraPool?: pg.Pool };

function pool(): pg.Pool {
  if (!process.env.DATABASE_URL) throw new DbError("no_db");
  if (!shared.letteraPool) {
    shared.letteraPool = new pg.Pool({ connectionString: process.env.DATABASE_URL.replace("sslmode=require", "sslmode=verify-full"), max: 5, idleTimeoutMillis: 5000, connectionTimeoutMillis: 10_000 });
    // Neon closes idle connections when it sleeps. The pool opens new ones as needed.
    shared.letteraPool.on("error", () => {});
    attachDatabasePool(shared.letteraPool);
  }
  return shared.letteraPool;
}

async function query<T extends pg.QueryResultRow>(sql: string, values: unknown[]): Promise<pg.QueryResult<T>> {
  try {
    return await pool().query<T>(sql, values);
  } catch (e) {
    if (e instanceof DbError) throw e;
    console.error("database", (e as { code?: string }).code ?? (e as Error).name);
    throw new DbError("storage");
  }
}

/**
 * There is no login. Each browser holds a random secret in a cookie that page scripts cannot read,
 * and the database stores only its hash. Whoever has the cookie sees the papers.
 */
export async function owner(create: boolean): Promise<string | null> {
  const jar = await cookies();
  let secret = jar.get(COOKIE)?.value;
  if (!secret || !/^[\w-]{43}$/.test(secret)) {
    if (!create) return null;
    secret = randomBytes(32).toString("base64url");
    jar.set(COOKIE, secret, { httpOnly: true, sameSite: "lax", secure: !!process.env.VERCEL, path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  return createHash("sha256").update(secret).digest("hex");
}

export async function listPapers(who: string): Promise<unknown[]> {
  const { rows } = await query<{ data: unknown }>("SELECT data FROM papers WHERE owner = $1 ORDER BY created_at DESC LIMIT $2", [who, MAX_PAPERS]);
  return rows.map((r) => r.data);
}

export async function savePaper(who: string, id: string, data: object): Promise<void> {
  const { rowCount } = await query(
    `INSERT INTO papers (owner, id, data)
     SELECT $1, $2, $3
     WHERE (SELECT count(*) FROM papers WHERE owner = $1 AND id <> $2) < $4
     ON CONFLICT (owner, id) DO UPDATE SET data = excluded.data, updated_at = now()`,
    [who, id, JSON.stringify(data), MAX_PAPERS],
  );
  if (!rowCount) throw new DbError("full");
}

export async function deletePaper(who: string, id: string): Promise<void> {
  await query("DELETE FROM papers WHERE owner = $1 AND id = $2", [who, id]);
}
