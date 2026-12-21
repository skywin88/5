import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import test from "node:test";

type ResolveContext = { parentURL?: string };
type ResolveResult = { url: string; shortCircuit?: boolean };
type NextResolve = (specifier: string, context: ResolveContext) => ResolveResult;
type RegisterHooksFn = (hooks: {
  resolve: (specifier: string, context: ResolveContext, nextResolve: NextResolve) => ResolveResult;
}) => void;

const registerHooks = (nodeModule as unknown as { registerHooks?: RegisterHooksFn }).registerHooks;
if (registerHooks) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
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
  appendGuestAckedWarningId,
  countAdminNotificationBadges,
  filterNoticesForViewer,
  filterUnackedGuestWarnings,
  isAdminNoticeUnread,
  markWarningAckedInHistory,
  mergeWarningHistory,
} = await import("../src/lib/admin-notifications-helpers");

test("filterNoticesForViewer filters vip-only notices and sorts newest first", () => {
  const notices = [
    { id: "n1", title: "All old", message: "m1", target: "all", createdAt: "2026-12-01T10:00:00Z" },
    { id: "n2", title: "VIP only", message: "m2", target: "vip", createdAt: "2026-12-02T10:00:00Z" },
    { id: "n3", title: "All new", message: "m3", target: "all", createdAt: "2026-12-03T10:00:00Z" },
  ];

  const freeResult = filterNoticesForViewer(notices, false);
  assert.deepEqual(
    freeResult.map((n) => n.id),
    ["n3", "n1"],
  );

  const vipResult = filterNoticesForViewer(notices, true);
  assert.deepEqual(
    vipResult.map((n) => n.id),
    ["n3", "n2", "n1"],
  );
});

test("mergeWarningHistory preserves ackedAt and deduplicates incoming warnings", () => {
  const existing: Array<{ id: string; title: string; ackedAt?: number }> = [
    { id: "w1", title: "Warn 1", ackedAt: 1000 },
  ];
  const incoming: Array<{ id: string; title: string; ackedAt?: number }> = [
    { id: "w1", title: "Warn 1 updated" },
    { id: "w2", title: "Warn 2" },
  ];
  const merged = mergeWarningHistory(existing, incoming);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((w) => w.id === "w1")?.ackedAt, 1000);

  const marked = markWarningAckedInHistory(merged, "w2", 2500);
  assert.equal(marked.find((w) => w.id === "w2")?.ackedAt, 2500);
});

test("guest ack helpers prevent recurring popup loops", () => {
  const warnings = [{ id: "g1" }, { id: "g2" }];
  const acked = appendGuestAckedWarningId([], "g1");
  assert.deepEqual(acked, ["g1"]);
  assert.deepEqual(
    filterUnackedGuestWarnings(warnings, acked).map((w) => w.id),
    ["g2"],
  );
});

test("countAdminNotificationBadges counts unseen notices, pending warnings, and support messages", () => {
  const notices = [
    { id: "n1", title: "Old", message: "", target: "all", createdAt: "2026-12-01T10:00:00Z" },
    { id: "n2", title: "New", message: "", target: "all", createdAt: "2026-12-05T10:00:00Z" },
  ];
  const seenAt = Date.parse("2026-12-02T00:00:00Z");
  assert.equal(isAdminNoticeUnread(notices[0], seenAt), false);
  assert.equal(isAdminNoticeUnread(notices[1], seenAt), true);

  const total = countAdminNotificationBadges({
    notices,
    seenNoticeAt: seenAt,
    pendingWarningsCount: 2,
    unreadSupportCount: 3,
  });
  assert.equal(total, 6);
});
