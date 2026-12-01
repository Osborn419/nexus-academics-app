import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  MIN_SETUP_TOKEN_LENGTH,
  isSetupConfigured,
  normaliseSetupToken,
  setupTokenMatches,
} from "../src/lib/setup-token.ts";

const TOKEN = "0123456789abcdef0123456789abcdef"; // 32 chars, the minimum
const OTHER = "fedcba9876543210fedcba9876543210";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");

// --- accepted tokens --------------------------------------------------------

test("setup accepts the exact configured token", () => {
  assert.equal(setupTokenMatches(TOKEN, TOKEN), true);
});

test("setup accepts a token longer than the minimum", () => {
  const long = "x".repeat(64);
  assert.equal(isSetupConfigured(long), true);
  assert.equal(setupTokenMatches(long, long), true);
});

// --- rejected tokens --------------------------------------------------------

test("setup rejects a different token of the same length", () => {
  assert.equal(setupTokenMatches(OTHER, TOKEN), false);
});

test("setup rejects a truncated token, an extended token and a prefix", () => {
  assert.equal(setupTokenMatches(TOKEN.slice(0, 31), TOKEN), false);
  assert.equal(setupTokenMatches(`${TOKEN}x`, TOKEN), false);
  assert.equal(setupTokenMatches(TOKEN.slice(0, 16), TOKEN), false);
});

test("setup comparison is case-sensitive", () => {
  assert.equal(setupTokenMatches(TOKEN.toUpperCase(), TOKEN), false);
});

test("setup rejects missing, blank and non-string submissions", () => {
  for (const value of [undefined, null, "", "   ", "\n\t", 42, {}, [], true]) {
    assert.equal(setupTokenMatches(value, TOKEN), false, `should reject ${JSON.stringify(value)}`);
  }
});

test("setup rejects everything when the server has no token configured", () => {
  for (const expected of [undefined, null, ""]) {
    assert.equal(setupTokenMatches(TOKEN, expected), false);
  }
});

test("interior characters still have to match exactly", () => {
  const spaced = `${TOKEN.slice(0, 16)} ${TOKEN.slice(16)}`; // 33 chars
  assert.equal(setupTokenMatches(spaced, TOKEN), false);
  assert.equal(setupTokenMatches("0123456789abcdef0123456789abcdeF", TOKEN), false);
});

// --- whitespace handling ----------------------------------------------------

test("whitespace around the submitted token is ignored", () => {
  for (const submitted of [
    ` ${TOKEN}`,
    `${TOKEN} `,
    `  ${TOKEN}\n`,
    `\n\t${TOKEN}\t\n `,
    `\u00a0${TOKEN}\u00a0`, // non-breaking spaces from copied text
  ]) {
    assert.equal(setupTokenMatches(submitted, TOKEN), true, `should accept ${JSON.stringify(submitted)}`);
  }
});

test("whitespace around the configured token is ignored", () => {
  for (const configured of [` ${TOKEN}`, `${TOKEN}\n`, `\n ${TOKEN} \t`]) {
    assert.equal(setupTokenMatches(TOKEN, configured), true);
    assert.equal(isSetupConfigured(configured), true);
  }
});

test("normaliseSetupToken trims ends but keeps the middle intact", () => {
  assert.equal(normaliseSetupToken(`  ${TOKEN}  `), TOKEN);
  assert.equal(normaliseSetupToken(` ${TOKEN.slice(0, 4)} ${TOKEN.slice(4)} `), `${TOKEN.slice(0, 4)} ${TOKEN.slice(4)}`);
  assert.equal(normaliseSetupToken(undefined), "");
  assert.equal(normaliseSetupToken(12345), "");
});

// --- "is the server configured at all" --------------------------------------

test("a token shorter than the minimum is treated as not configured", () => {
  assert.equal(MIN_SETUP_TOKEN_LENGTH, 32);
  assert.equal(isSetupConfigured("a".repeat(31)), false);
  assert.equal(isSetupConfigured("a".repeat(32)), true);
  assert.equal(isSetupConfigured(undefined), false);
  assert.equal(isSetupConfigured(""), false);
  assert.equal(isSetupConfigured("          "), false);
  // Whitespace is not length: 32 spaces is an empty token, not a long one.
  assert.equal(isSetupConfigured(" ".repeat(32)), false);
});

// --- regression guards on the wiring ---------------------------------------

test("the setup form renders a token field and submits it", () => {
  const form = read("src/components/auth-forms.tsx");
  assert.match(
    form,
    /type="password"(?:(?!"type="password)[\s\S]){0,600}?value=\{setupToken\}/,
    "SetupForm must render a password-style input bound to setupToken",
  );
  assert.match(
    form,
    /postAuth\("setup",\s*\{[^}]*setupToken[^}]*\}\)/,
    "the setup request must include the token",
  );
  assert.match(
    form,
    /setupToken:\s*setupToken\.trim\(\)/,
    "the submitted token should be trimmed in the browser",
  );
});

test("the setup route validates through the shared token helpers", () => {
  const route = read("src/app/api/auth/route.ts");
  assert.match(route, /isSetupConfigured\(expected\)/, "route must check configuration first");
  assert.match(route, /setupTokenMatches\(payload\.setupToken, expected\)/, "route must compare via the helper");
  assert.doesNotMatch(route, /sameSecret/, "the ad-hoc comparator should be gone");
});

test("the token is never logged by the form or the route", () => {
  for (const path of ["src/components/auth-forms.tsx", "src/app/api/auth/route.ts", "src/lib/setup-token.ts"]) {
    const source = read(path);
    for (const line of source.split("\n")) {
      if (!/console\.(log|info|warn|error|debug|trace)/.test(line)) continue;
      assert.doesNotMatch(line, /setupToken|ADMIN_SETUP_TOKEN|expected|provided/, `token logged in ${path}`);
    }
  }
});
