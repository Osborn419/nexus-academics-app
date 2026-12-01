import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import { parseDatabaseUrl, resolveSsl } from "./tls";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required. See .env.example for connection settings.");
}

const { url, connectionString } = parseDatabaseUrl(databaseUrl);
const ssl = resolveSsl(url);

const poolConfig: PoolConfig = {
  connectionString,
  application_name: "nexus-academics",
  max: Number(process.env.PG_POOL_MAX ?? 10),
  idleTimeoutMillis: Number(process.env.PG_IDLE_TIMEOUT_MS ?? 30_000),
  connectionTimeoutMillis: Number(process.env.PG_CONNECTION_TIMEOUT_MS ?? 10_000),
  ssl,
};

const globalForDb = globalThis as typeof globalThis & {
  __nexusAcademicsPool?: Pool;
};

export const pool = globalForDb.__nexusAcademicsPool ?? new Pool(poolConfig);

if (process.env.NODE_ENV !== "production") {
  globalForDb.__nexusAcademicsPool = pool;
}

export const db = drizzle(pool);
