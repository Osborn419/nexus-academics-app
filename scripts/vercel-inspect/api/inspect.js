// One-shot READ-ONLY database inspector. Deployed temporarily to the legacy
// Vercel project so its own (sealed) DATABASE_URL can be used in place,
// without the credential ever leaving Vercel. Reports schema metadata and row
// counts only - never row contents, never credentials. Access requires a
// 256-bit token; the deployment is deleted right after one read.
const { Client } = require("pg");
const TOKEN = "35506656880aee87cebdab0974d6352038d658ce19c5d116ee76621b1d33865a";

async function tryQuery(client, sql, params) {
  try { return { rows: (await client.query(sql, params)).rows }; }
  catch (e) { return { error: String((e && e.message) || e) }; }
}

module.exports = async (req, res) => {
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  const url = new URL(req.url, "http://local");
  if (url.searchParams.get("token") !== TOKEN) {
    res.statusCode = 401;
    return res.end(JSON.stringify({ error: "unauthorized" }));
  }
  const out = { ok: false };
  let client;
  try {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) { out.error = "DATABASE_URL is not set in this environment"; return res.end(JSON.stringify(out)); }
    out.host = new URL(dbUrl).hostname; // hostname only - never user/password
    client = new Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000, statement_timeout: 8000 });
    await client.connect();
    await client.query("set default_transaction_read_only = on");
    await client.query("begin isolation level repeatable read read only");
    const v = await tryQuery(client, "select version()");
    out.server = v.rows ? v.rows[0].version : v.error;
    const t = await tryQuery(client, "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1");
    out.tables = {};
    for (const row of t.rows || []) {
      const name = row.table_name;
      const c = await tryQuery(client, 'select count(*)::int as n from "' + name + '"');
      const cols = await tryQuery(client, "select column_name, udt_name, is_nullable from information_schema.columns where table_schema='public' and table_name=$1 order by ordinal_position", [name]);
      out.tables[name] = {
        rows: c.rows ? c.rows[0].n : c.error,
        columns: (cols.rows || []).map((x) => x.column_name + ":" + x.udt_name + (x.is_nullable === "NO" ? "!" : "")),
      };
    }
    // Non-PII activity signal: when were accounts created (counts + bounds only).
    const act = await tryQuery(client, "select count(*)::int as profiles, min(created_at) as first_created, max(created_at) as last_created from profiles");
    out.profiles_activity = act.rows ? act.rows[0] : act.error;
    await client.query("rollback");
    out.ok = true;
  } catch (e) {
    out.error = String((e && e.message) || e);
  } finally {
    if (client) { try { await client.end(); } catch {} }
  }
  res.end(JSON.stringify(out, null, 1));
};
