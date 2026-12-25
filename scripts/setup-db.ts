// Creates Lettera's table. Uses the direct connection when there is one, as Neon advises for schema changes.
import { readFile } from "node:fs/promises";
import pg from "pg";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = new pg.Client({ connectionString: url.replace("sslmode=require", "sslmode=verify-full") });
await db.connect();
await db.query(await readFile("db/schema.sql", "utf8"));
await db.end();
console.log("Database is ready");
