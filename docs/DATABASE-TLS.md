# Database TLS: verified connections to Supabase

## The problem this fixes

Connecting to the Supabase pooler with certificate verification enabled failed with:

```
self-signed certificate in certificate chain
```

Two things combine to cause it:

1. Supabase's pooler (`*.pooler.supabase.com`) presents a certificate chain that ends at
   **Supabase Root 2021 CA** — a private, self-signed root. Node ships Mozilla's public roots,
   so this root is unknown to it.
2. Modern `pg` treats `sslmode=require` in a connection URL as *verify-full*, and the connection
   string outranks an explicit `ssl` option. So a pasted `?sslmode=require` silently forced full
   verification that could never succeed.

The password was never involved: the handshake fails before any credential is sent.

## What the application does now

`src/db/tls.ts` decides TLS for every connection, and `src/db/index.ts` applies it:

| Host | Trust anchor | Verification |
| --- | --- | --- |
| `*.pooler.supabase.com`, `*.supabase.co`, `supabase.com` | bundled Supabase Root 2021 CA **plus** the public roots | `rejectUnauthorized: true` |
| any other remote host | system/public roots | `rejectUnauthorized: true` |
| `localhost`, `127.0.0.1`, `::1`, `0.0.0.0` | none | TLS off (local development) |

Connection-string TLS parameters (`sslmode`, `sslrootcert`, `sslcert`, `sslkey`,
`uselibpqcompat`) are **stripped** before the pool is created, so the policy above always wins
whichever form of URI is pasted into the host. Non-TLS parameters such as `pgbouncer=true` and
`connect_timeout` are preserved.

Verification is therefore on everywhere. Nothing is downgraded to make the pooler work.

## The certificate

`src/db/tls.ts` embeds the public certificate and pins its fingerprint:

| | |
| --- | --- |
| Subject / Issuer | `C=US, ST=Delware, L=New Castle, O=Supabase Inc, CN=Supabase Root 2021 CA` |
| Validity | 2021-04-28 → 2031-04-26 |
| SHA-256 | `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA` |
| Source | `https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt` (same file as Dashboard → Database → SSL configuration) |

It is a **public certificate, not a secret**. It is committed so a change is reviewable as a
diff. `tests/db-tls.test.mjs` fails the build if the embedded PEM's fingerprint differs from the
pinned value, if it is outside its validity window, or if verification is ever disabled by
default.

## Opting out (deliberately, never by default)

| Setting | Effect | Use |
| --- | --- | --- |
| unset | verified (this document) | everything, including production |
| `PGSSLMODE=disable` | plaintext | local development only |
| `PGSSLMODE=no-verify` | encrypted, server identity **not** verified | last resort; an interceptor can impersonate the database and capture the password |

## Rotating the CA

1. Download the new certificate from the Supabase dashboard.
2. `openssl x509 -in <file> -noout -subject -dates -fingerprint -sha256`.
3. Add the PEM next to the current one in `SUPABASE_PROD_CA_PEM` or update it, and update
   `SUPABASE_PROD_CA_SHA256` and the doc block.
4. Run `npm test` — the fingerprint pin and validity-window tests must pass.
5. Deploy. Keep the previous PEM until Supabase stops serving the old chain.

## Verifying a deployment by hand

The application logs nothing secret; if a connection fails you will see the pg error text in the
function logs. A successful verified connection is silent — the presence of course data on
`/courses` is the practical proof.
