import { describe, expect, it } from "vitest";

import { checkCronAuthorization } from "./authorization";

const SECRET = "test-secret";

describe("checkCronAuthorization", () => {
  it("accepts the Vercel bearer header", () => {
    expect(checkCronAuthorization(SECRET, `Bearer ${SECRET}`)).toBeNull();
  });

  it("reports a deployment without CRON_SECRET, whatever the header", () => {
    expect(checkCronAuthorization(undefined, `Bearer ${SECRET}`)).toBe(
      "secret_not_configured",
    );
    expect(checkCronAuthorization("", null)).toBe("secret_not_configured");
  });

  it("reports a request without the header", () => {
    expect(checkCronAuthorization(SECRET, null)).toBe("header_missing");
    expect(checkCronAuthorization(SECRET, "")).toBe("header_missing");
  });

  it("reports a header that does not match", () => {
    expect(checkCronAuthorization(SECRET, "Bearer other-secret")).toBe(
      "header_mismatch",
    );
    expect(checkCronAuthorization(SECRET, SECRET)).toBe("header_mismatch");
  });
});
