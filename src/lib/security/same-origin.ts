/**
 * Sonar — is this POST coming from a page of this same site?
 *
 * Route handlers that act on the session cookie need the CSRF check that
 * Next.js runs for server actions on its own: the browser's Origin header
 * must name the host the request was sent to. Browsers always send Origin
 * on a POST and a page cannot forge it. The session cookie is also
 * SameSite=Lax, so this is the second layer, not the only one.
 *
 * Host: x-forwarded-host first (set by the Vercel edge), then host, the same
 * order Next.js uses for its server-action check.
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
