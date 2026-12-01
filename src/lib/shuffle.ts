import { randomInt } from "node:crypto";

/**
 * Cryptographically seeded Fisher–Yates shuffle. Returns a NEW array; the
 * input is never mutated. Used to randomise quiz question order per sitting
 * (answers are always marked server-side, so order never affects grading).
 */
export function secureShuffle<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
