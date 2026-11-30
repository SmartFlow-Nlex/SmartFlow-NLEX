/* TC-UT-01  Roles and Access / Role-to-page access rule
 * lib/auth-access.ts: canAccess(role, pathname), isRole, FALLBACK_ROLE.
 * A missing or malformed role is resolved exactly as app/dashboard/layout.tsx
 * does it: isRole(metadata?.role) ? metadata.role : FALLBACK_ROLE. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { canAccess, canWriteOps, canWriteMobile, canUploadData, canPublishToMobile, isRole, FALLBACK_ROLE, type Role } from "../../lib/auth-access.ts";

const resolve = (raw: unknown): Role => (isRole(raw) ? raw : FALLBACK_ROLE);

const cases: Array<[string, unknown, string, boolean]> = [
  ["a", "data-analyst", "/dashboard/audit-log", true],
  ["b", "tcc-operator", "/dashboard/audit-log", false],
  ["c", "tcc-operator", "/dashboard/scenario-sandbox", true],
  // Role-based access of 30 Nov 2026: every role opens the sandbox and Data Management; Emissions is hidden from the
  // Incident operator only; the audit log is the Data analyst's.
  ["d", "incident-operator", "/dashboard/scenario-sandbox", true],
  ["e", undefined, "/dashboard/traffic", true],
  ["f", undefined, "/dashboard/sustainability", false],
  ["g", "Admin123", "/dashboard/audit-log", false],
  ["h", "tcc-operator", "/dashboard/sustainability", true],
  ["i", "data-analyst", "/dashboard/sustainability", true],
  ["j", "incident-operator", "/dashboard/data-management", true],
  ["k", "tcc-operator", "/dashboard/data-management", true],
  ["l", "incident-operator", "/dashboard/mobile", true],
  ["m", "incident-operator", "/dashboard/maintenance", true],
  ["n", "incident-operator", "/dashboard/audit-log/export", false],
];

for (const [id, raw, path, expected] of cases) {
  test(`TC-UT-01${id}: role=${String(raw)} ${path} -> ${expected ? "allowed" : "denied"}`, () => {
    assert.equal(canAccess(resolve(raw), path), expected);
  });
}

test("TC-UT-01: missing or malformed role is treated as Incident operator", () => {
  assert.equal(FALLBACK_ROLE, "incident-operator");
  assert.equal(resolve(undefined), "incident-operator");
  assert.equal(resolve("Admin123"), "incident-operator");
});

/* What each role may CHANGE on the pages every role may open (30 Nov 2026). Same lists as the API's authorizeRoles. */
const writes: Array<[string, (r: Role) => boolean, Role[]]> = [
  ["Maintenance", canWriteOps, ["tcc-operator"]],
  ["Mobile App control center", canWriteMobile, ["tcc-operator"]],
  ["Data Management upload/publish/undo", canUploadData, ["data-analyst"]],
  ["Incident tab Publish in Mobile App", canPublishToMobile, ["tcc-operator"]],
];
const ALL_ROLES: Role[] = ["data-analyst", "tcc-operator", "incident-operator"];
for (const [what, may, allowed] of writes) {
  test(`TC-UT-01w: ${what} is changed by ${allowed.join(", ")} only`, () => {
    for (const r of ALL_ROLES) assert.equal(may(r), allowed.includes(r), `${r}`);
    assert.equal(may("pending" as never), false, "pending");
  });
}

test("TC-UT-01w: before the server answers, write controls stay and the API decides; the publish link waits", () => {
  assert.equal(canWriteOps(null), true);
  assert.equal(canWriteMobile(null), true);
  assert.equal(canUploadData(null), true);
  assert.equal(canPublishToMobile(null), false);
});
