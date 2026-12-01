const { Client } = require("pg");
const scrub = (s) => String(s == null ? "" : s).replace(/\/\/[^@\s/]*@/g, "//***@").replace(/postgres(ql)?:\/\/\S+/gi, "postgres://***");
const out = (t, o) => console.log("DDL|" + t + "|" + scrub(typeof o === "string" ? o : JSON.stringify(o)));
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 12000, statement_timeout: 25000 });
  try { await c.connect(); } catch (e) { out("connect", { e: String(e.message).slice(0, 100) }); return; }
  let sp = 0;
  const r = async (sql) => {
    sp += 1; const n = "s" + sp;
    try { await c.query("savepoint " + n); } catch {}
    try { const x = await c.query(sql); try { await c.query("release savepoint " + n); } catch {} return x.rows; }
    catch (e) { try { await c.query("rollback to savepoint " + n); } catch {} return [{ err: String(e.message).slice(0, 100) }]; }
  };
  try {
    await c.query("set default_transaction_read_only = on");
    await c.query("begin isolation level repeatable read read only");
    const cols = await r("select c.relname as tbl, string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' NOT NULL' else '' end || coalesce(' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid), ''), ', ' order by a.attnum) as cols from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped group by c.relname order by c.relname");
    for (const row of cols) out("table", row.tbl + " :: " + row.cols);
    const cons = await r("select conrelid::regclass::text as tbl, string_agg(pg_get_constraintdef(oid), '; ' order by conname) as defs from pg_constraint where connamespace = 'public'::regnamespace and contype in ('p','f','u','c') group by 1 order by 1");
    for (const row of cons) out("constraints", row.tbl + " :: " + row.defs);
    await c.query("rollback");
    out("done", "ok");
  } catch (e) { out("fatal", String(e.message).slice(0, 150)); }
  finally { try { await c.end(); } catch {} }
  console.log("DDL_END");
})();
