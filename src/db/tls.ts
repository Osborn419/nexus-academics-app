import { rootCertificates } from "node:tls";

/**
 * Supabase's published root certificate ("Supabase Root 2021 CA").
 *
 * The connection pooler at *.pooler.supabase.com presents a certificate chain
 * that terminates at this root. It is a private, self-signed root, so it is not
 * in Node's bundled trust store — which is why strict TLS verification fails
 * with "self-signed certificate in certificate chain" unless the root is
 * supplied explicitly. Supplying it keeps verification ON; it does not weaken it.
 *
 * Provenance
 *   source      https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
 *               (same file as Supabase Dashboard → Database → SSL configuration →
 *               download certificate)
 *   subject     C=US, ST=Delware, L=New Castle, O=Supabase Inc, CN=Supabase Root 2021 CA
 *   issuer      identical to subject (self-signed, CA constraint: CA:TRUE)
 *   validity    2021-04-28 10:56:53 UTC → 2031-04-26 10:56:53 UTC
 *   serial      6CBC4CA1DEB63F692D0A2024C67289C2D13D54F6
 *   sha256      80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA
 *   key         RSA 2048, sha256WithRSAEncryption
 *
 * This is a public certificate, not a secret. It is committed so that a change
 * to it is reviewable as a diff, and tests/db-tls.test.mjs pins the fingerprint
 * above so an accidental or malicious swap fails the build.
 *
 * Rotation: when Supabase publishes a successor CA, add its PEM here, keep this
 * one until the pooler stops serving the old chain, then remove it.
 */
export const SUPABASE_PROD_CA_PEM = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----`;

/** SHA-256 of the DER encoding, as printed by `openssl x509 -fingerprint -sha256`. */
export const SUPABASE_PROD_CA_SHA256 =
  "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA";


/**
 * TLS policy for the PostgreSQL connection.
 *
 * Default is verification ON. The only host class that needs help is Supabase:
 * its pooler chain ends at a private root that Node does not ship, so that root
 * is supplied explicitly rather than disabling verification.
 *
 * Opting out is possible but must be explicit and is never the default:
 *   PGSSLMODE=disable    → plaintext (local development only)
 *   PGSSLMODE=no-verify  → encrypted, server identity NOT verified (insecure:
 *                          an attacker who can intercept the connection can
 *                          impersonate the database and capture the password)
 */
export type SslConfig = false | { ca?: string[]; rejectUnauthorized: boolean };

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);

/** Connection-string parameters that would otherwise override the policy below. */
const SSL_URL_PARAMS = ["sslmode", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"];

export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname.toLowerCase());
}

/**
 * Supabase hosts: the pooler (*.pooler.supabase.com), the API host (*.supabase.co)
 * and the direct database host (db.<ref>.supabase.co).
 */
export function isSupabaseHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return (
    host === "supabase.com" ||
    host.endsWith(".supabase.com") ||
    host === "supabase.co" ||
    host.endsWith(".supabase.co")
  );
}

/**
 * Parse DATABASE_URL and drop TLS parameters from it.
 *
 * node-postgres lets the connection string override the explicit `ssl` option,
 * so a pasted `?sslmode=require` would silently outrank this module's policy and
 * fail verification against the Supabase root. Removing those parameters means
 * the policy here always wins, whichever form of the URI is pasted into the host.
 */
export function parseDatabaseUrl(raw: string): { url: URL; connectionString: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL.");
  }

  let changed = false;
  for (const param of SSL_URL_PARAMS) {
    if (url.searchParams.has(param)) {
      url.searchParams.delete(param);
      changed = true;
    }
  }

  // Rebuild without a spurious trailing "?" when nothing but TLS params were present.
  const connectionString = changed ? url.toString().replace(/\?$/, "") : raw;
  return { url, connectionString };
}

export function resolveSsl(
  url: URL,
  env: Record<string, string | undefined> = process.env,
): SslConfig {
  const mode = (env.PGSSLMODE ?? "").toLowerCase();

  if (mode === "disable") return false;
  if (mode === "no-verify") return { rejectUnauthorized: false };

  if (isLocalHost(url.hostname)) return false;

  if (isSupabaseHost(url.hostname)) {
    // Trust Supabase's published root *in addition to* the public roots, so a
    // future move to a publicly trusted certificate keeps working.
    return { ca: [SUPABASE_PROD_CA_PEM, ...rootCertificates], rejectUnauthorized: true };
  }

  return { rejectUnauthorized: true };
}
