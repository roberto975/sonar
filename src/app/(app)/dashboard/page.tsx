/**
 * Sonar — dashboard placeholder (Sprint 0).
 *
 * The middleware redirects members away from `/admin/*` to here, and
 * the /login page (passo 7) will eventually land successful logins
 * on this route too. The real content — assignments pendentes,
 * concluídos, "Meu relatório" card — lands in Sprint 3 (see
 * docs/ROADMAP.md). For Sprint 0 this exists only so the redirect
 * has a valid target and the auth flow can be smoke-tested end to
 * end without 404s.
 */
export default function DashboardPage() {
  return (
    <div className="p-8">Dashboard (placeholder Sprint 0)</div>
  );
}
