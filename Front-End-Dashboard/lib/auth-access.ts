/* Who may see which page.
 *
 * These rules existed twice in dashboard/layout.tsx -- once to filter the
 * sidebar and once again, restated as pathname comparisons, to redirect anyone
 * who typed the URL directly. Two copies of the same list is one copy too many:
 * adding an admin page meant remembering both, and the sidebar hiding a link
 * that the guard still allowed would have looked like protection without being
 * any.
 *
 * The backend enforces the same divisions in middleware/auth.middleware.ts.
 * That is the boundary that matters -- this file only decides what the
 * interface offers, and a static export has no server to ask. See
 * Chapter4_Auth_Session_Management.md.
 */

/** Roles carried in Supabase user_metadata.role. */
export type Role = "data-analyst" | "tcc-operator" | "incident-operator";

/**
 * Least privilege, applied when a session exists but carries no role.
 *
 * Previously "data-analyst" -- the MOST privileged role -- which meant a user
 * whose metadata was missing silently received administrator navigation.
 */
export const FALLBACK_ROLE: Role = "incident-operator";

/** Routes each role may not reach. A role absent from this map may reach everything.
 *
 *  Role-based access, 30 Nov 2026 (the user's matrix):
 *    Overview, Traffic, Incident, Map comparison, Sandbox ... all three roles
 *    Emissions (/sustainability) .......... TCC operator, Data analyst; hidden from the Incident operator
 *    Maintenance .......................... TCC operator changes it; Data analyst, Incident operator view
 *    Mobile App control center ............ TCC operator changes it; the other two view
 *    Data Management ...................... Data analyst loads data; the other two view
 *    Audit logs ........................... Data analyst only
 *  Pages every role may open but not every role may change are gated by the can* helpers below. */
const DENIED: Partial<Record<Role, readonly string[]>> = {
  "tcc-operator": [
    "/dashboard/audit-log",
  ],
  "incident-operator": [
    "/dashboard/sustainability",
    "/dashboard/audit-log",
  ],
};

/** Where a user is sent when they reach a page their role does not permit. */
export const FALLBACK_ROUTE = "/dashboard";

/** Where a user is sent when there is no session at all. */
export const LOGIN_ROUTE = "/";

/**
 * Roles the API lets change maintenance schedules: the same list as authorizeRoles(["tcc-operator"]) in
 * Back-End/src/routes/maintenance.routes.ts. Every role may open the page; the Data analyst and the Incident operator
 * only read it (30 Nov 2026: scheduling roadworks is the TCC's call, not the analyst's).
 */
export const OPS_WRITE_ROLES: readonly Role[] = ["tcc-operator"];

/** Roles the API lets change what the mobile app shows (mobile-config.routes.ts PUT): the TCC operator only. */
export const MOBILE_WRITE_ROLES: readonly Role[] = ["tcc-operator"];

/** Roles the API lets load, publish or undo data (upload.routes.ts writes): the Data analyst only. */
export const DATA_WRITE_ROLES: readonly Role[] = ["data-analyst"];

/** `null` (the server has not said yet): offer the controls, and let the API, which checks every write, decide. */
function mayWrite(roles: readonly Role[], role: Role | "pending" | null): boolean {
  if (role == null) return true;
  return role !== "pending" && roles.includes(role);
}

/**
 * Whether the page should offer its write controls (21 Nov 2026, audit G-4). The pages used to show them to every
 * role, so an incident operator could fill in a whole schedule and only then be told "Access denied".
 *
 * `null` means the server has not said yet (or could not be asked): the controls stay, and the API, which checks
 * the role on every write regardless, decides. Hiding them until the answer came would lock out the roles that may
 * write whenever the server is slow to wake.
 */
export function canWriteOps(role: Role | "pending" | null): boolean {
  return mayWrite(OPS_WRITE_ROLES, role);
}

/** Whether the Mobile App control center offers its switches, editor and Save (TCC operator). */
export function canWriteMobile(role: Role | "pending" | null): boolean {
  return mayWrite(MOBILE_WRITE_ROLES, role);
}

/** Whether Data Management offers upload, publish and undo (Data analyst). */
export function canUploadData(role: Role | "pending" | null): boolean {
  return mayWrite(DATA_WRITE_ROLES, role);
}

/** Whether the Incident tab offers "Publish in Mobile App": publishing is the TCC operator's, as in the control center.
 *  Unlike the write controls this waits for the server's answer: it is a link to another page, not a form to fill. */
export function canPublishToMobile(role: Role | "pending" | null): boolean {
  return role != null && role !== "pending" && MOBILE_WRITE_ROLES.includes(role);
}

export function isRole(value: unknown): value is Role {
  return value === "data-analyst" || value === "tcc-operator" || value === "incident-operator";
}

/**
 * Whether `role` may open `pathname`.
 *
 * Matches on segment boundaries rather than equality, so that a future
 * /dashboard/audit-log/export is denied along with its parent instead of
 * slipping through as an unlisted path.
 */
export function canAccess(role: Role, pathname: string): boolean {
  const denied = DENIED[role];
  if (!denied) return true;
  return !denied.some((route) => pathname === route || pathname.startsWith(route + "/"));
}
