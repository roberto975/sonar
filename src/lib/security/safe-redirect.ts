/**
 * Sonar — where to send someone after login (open-redirect guard).
 *
 * The proxy sends a visitor without a session to /login?from=<the page they
 * asked for>, and the login returns them there. `from` travels in the URL,
 * so anyone can write it: a link to the real Sonar login with a crafted
 * `from` would, after a genuine login, drop the person on another site, the
 * setup for a fake "session expired, type your password again" page.
 *
 * Checking that the value starts with one slash is not enough. Browsers
 * read a backslash as a slash and drop tabs and line breaks from URLs, so
 * "/\evil.example" and "/<tab>/evil.example" both become
 * "//evil.example": another host. The value is therefore refused when it
 * holds a backslash or a control character, and then resolved the way a
 * browser would: it must stay on the origin it was resolved against.
 */

const DEFAULT_DESTINATION = "/dashboard";

/** Only used to resolve the path; never a real destination. */
const RESOLUTION_BASE = "https://sonar.invalid";

const BACKSLASH = "\\";
const FIRST_PRINTABLE = 0x20;
const DELETE = 0x7f;

/**
 * PURE. The path to navigate to after login: `from` when it is a path
 * inside this site, the dashboard otherwise. The bare root is refused too:
 * "/" only bounces to the dashboard, so going there directly skips a hop.
 */
export function safeRedirectPath(from: unknown): string {
  if (typeof from !== "string") return DEFAULT_DESTINATION;
  if (!from.startsWith("/") || from.startsWith("//") || from === "/") {
    return DEFAULT_DESTINATION;
  }
  if (hasBackslashOrControl(from)) return DEFAULT_DESTINATION;

  let resolved: URL;
  try {
    resolved = new URL(from, RESOLUTION_BASE);
  } catch {
    return DEFAULT_DESTINATION;
  }
  if (resolved.origin !== RESOLUTION_BASE) return DEFAULT_DESTINATION;
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

function hasBackslashOrControl(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (character === BACKSLASH || code < FIRST_PRINTABLE || code === DELETE) {
      return true;
    }
  }
  return false;
}
