import { describe, expect, it } from "vitest";

import { safeRedirectPath } from "./safe-redirect";

describe("safeRedirectPath", () => {
  it.each([
    ["/dashboard", "/dashboard"],
    ["/admin/colaboradores", "/admin/colaboradores"],
    ["/admin/ciclos/abc/edit?step=5", "/admin/ciclos/abc/edit?step=5"],
    ["/relatorio/abc#detalhamento", "/relatorio/abc#detalhamento"],
  ])("keeps a path inside the site: %s", (from, expected) => {
    expect(safeRedirectPath(from)).toBe(expected);
  });

  it.each([
    ["protocol-relative", "//evil.example"],
    ["backslash read as a slash", "/\\evil.example"],
    ["backslash further in", "/admin\\..\\..\\evil.example"],
    ["tab the browser drops", "/\t/evil.example"],
    ["line break the browser drops", "/\n/evil.example"],
    ["absolute URL", "https://evil.example/login"],
    ["scheme without slashes", "javascript:alert(1)"],
    ["no leading slash", "dashboard"],
    ["bare root", "/"],
    ["empty", ""],
  ])("falls back to the dashboard for %s", (_label, from) => {
    expect(safeRedirectPath(from)).toBe("/dashboard");
  });

  it("falls back when the value is not a string", () => {
    expect(safeRedirectPath(null)).toBe("/dashboard");
    expect(safeRedirectPath(undefined)).toBe("/dashboard");
    expect(safeRedirectPath(42)).toBe("/dashboard");
  });
});
