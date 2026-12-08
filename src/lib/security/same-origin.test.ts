import { describe, expect, it } from "vitest";

import { isSameOriginRequest } from "./same-origin";

function post(headers: Record<string, string>): Request {
  return new Request("https://app.example.com/api/avaliacoes", {
    method: "POST",
    headers,
  });
}

describe("isSameOriginRequest", () => {
  it("accepts a POST from a page of the same host", () => {
    expect(
      isSameOriginRequest(
        post({ origin: "https://app.example.com", host: "app.example.com" }),
      ),
    ).toBe(true);
  });

  it("uses the forwarded host behind the Vercel edge", () => {
    expect(
      isSameOriginRequest(
        post({
          origin: "https://app.example.com",
          host: "sonar-abc.vercel.app",
          "x-forwarded-host": "app.example.com",
        }),
      ),
    ).toBe(true);
  });

  it("rejects another site", () => {
    expect(
      isSameOriginRequest(
        post({ origin: "https://evil.example.net", host: "app.example.com" }),
      ),
    ).toBe(false);
  });

  it("rejects a request without Origin, or with an unreadable one", () => {
    expect(isSameOriginRequest(post({ host: "app.example.com" }))).toBe(false);
    expect(
      isSameOriginRequest(post({ origin: "null", host: "app.example.com" })),
    ).toBe(false);
  });
});
