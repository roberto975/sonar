import { getCompanyContext } from "@/lib/auth/context";
import { buildMembersTemplate } from "@/lib/colaboradores/excel";

/**
 * GET /api/colaboradores/template — downloads the blank .xlsx import
 * model (column headers only, no data).
 *
 * Lives under /api (the proxy's matcher excludes /api/*, CLAUDE.md §7),
 * so it validates auth INTERNALLY here: getCompanyContext throws
 * without a session (→ 401) and members are rejected (→ 403). It is
 * deliberately NOT under /admin — a page-area download would make the
 * proxy capture it as a post-login `from` target, and redirecting to a
 * file-download route after login hangs the SPA ("rendering…"). Nothing
 * tenant-specific is emitted (just the headers), so there is no company
 * data to scope.
 */
export async function GET(): Promise<Response> {
  let role: string;
  try {
    role = (await getCompanyContext()).role;
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }
  if (role === "member") {
    return new Response("Forbidden", { status: 403 });
  }

  const buffer = await buildMembersTemplate();
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="modelo-colaboradores.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
