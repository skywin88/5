import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import test from "node:test";

type ResolveContext = { parentURL?: string };
type ResolveResult = { url: string; shortCircuit?: boolean };
type NextResolve = (specifier: string, context: ResolveContext) => ResolveResult;
type RegisterHooksFn = (hooks: {
  resolve: (specifier: string, context: ResolveContext, nextResolve: NextResolve) => ResolveResult;
}) => void;

const srcRootUrl = new URL("../src/", import.meta.url).href;
const registerHooks = (nodeModule as unknown as { registerHooks?: RegisterHooksFn }).registerHooks;
if (registerHooks) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith("@/")) {
        const sub = specifier.slice(2);
        const target = /\.[a-z0-9]+$/i.test(sub) ? `${srcRootUrl}${sub}` : `${srcRootUrl}${sub}.ts`;
        return nextResolve(target, context);
      }
      if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        !/\.[a-z0-9]+$/i.test(specifier)
      ) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
}

const {
  DEFAULT_PUBLIC_ADULT_CONFIG,
  isAdultPath,
  isAdultSurfacePath,
  normalizePublicAdultConfig,
  sanitizeNeutralExitUrl,
  signAdultGateCookie,
  verifyAdultGateCookie,
} = await import("../src/lib/adult-gate");

test("signAdultGateCookie and verifyAdultGateCookie round-trip valid payload", async () => {
  const token = await signAdultGateCookie({
    userId: "user-123",
    backendGateToken: "gate-token-xyz",
  });
  const verified = await verifyAdultGateCookie(token, "user-123");
  assert.ok(verified);
  assert.equal(verified.userId, "user-123");
  assert.equal(verified.backendGateToken, "gate-token-xyz");
  assert.ok(verified.exp > Date.now());
});

test("verifyAdultGateCookie rejects tampered, expired, or mismatched user cookies", async () => {
  const valid = await signAdultGateCookie({
    userId: "user-123",
    backendGateToken: "gate-token-xyz",
  });

  // Tampered payload
  const [payload, sig] = valid.split(".");
  const tamperedPayload = `${payload.slice(0, -1)}${payload.endsWith("A") ? "B" : "A"}`;
  assert.equal(await verifyAdultGateCookie(`${tamperedPayload}.${sig}`), null);

  // Mismatched expectedUserId
  assert.equal(await verifyAdultGateCookie(valid, "other-user"), null);

  // Expired cookie
  const expired = await signAdultGateCookie({
    userId: "user-123",
    backendGateToken: "gate-token-xyz",
    exp: Date.now() - 1000,
  });
  assert.equal(await verifyAdultGateCookie(expired), null);

  // Empty/malformed
  assert.equal(await verifyAdultGateCookie(null), null);
  assert.equal(await verifyAdultGateCookie("not-a-cookie"), null);
});

test("isAdultPath and isAdultSurfacePath match /phim18 and /api/adult accurately", () => {
  assert.equal(isAdultPath("/phim18"), true);
  assert.equal(isAdultPath("/phim18/"), true);
  assert.equal(isAdultPath("/phim18/clip-ngan"), true);
  assert.equal(isAdultPath("/phim18/xem-chung/room-1"), true);

  assert.equal(isAdultPath("/phim18plus"), false);
  assert.equal(isAdultPath("/phimhay"), false);
  assert.equal(isAdultPath("/login"), false);
  assert.equal(isAdultPath("/"), false);

  assert.equal(isAdultSurfacePath("/phim18/video"), true);
  assert.equal(isAdultSurfacePath("/api/adult/gate"), true);
  assert.equal(isAdultSurfacePath("/api/adult/public-config"), true);
  assert.equal(isAdultSurfacePath("/api/movies/related"), false);
});

test("normalizePublicAdultConfig and sanitizeNeutralExitUrl fail closed on unsafe inputs", () => {
  assert.deepEqual(normalizePublicAdultConfig(null), DEFAULT_PUBLIC_ADULT_CONFIG);
  assert.equal(sanitizeNeutralExitUrl("javascript:alert(1)"), "/phimhay");
  assert.equal(sanitizeNeutralExitUrl("//evil.example/phish"), "/phimhay");
  assert.equal(sanitizeNeutralExitUrl("https://news.ycombinator.com/"), "https://news.ycombinator.com/");
  assert.equal(sanitizeNeutralExitUrl("/phimhay"), "/phimhay");
});
