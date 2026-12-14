import { afterEach, describe, expect, it, vi } from "vitest";

import { postEvaluation } from "./post-evaluation";

const PAYLOAD = {
  assignmentId: "00000000-0000-4000-8000-000000000001",
  answers: [
    {
      questionId: "00000000-0000-4000-8000-000000000002",
      score: 4,
      comment: null,
    },
  ],
  sectionComments: [],
};

function replyWith(body: string, status = 200): void {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(body, {
        status,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("postEvaluation", () => {
  it("posts the answers as JSON to the route", async () => {
    replyWith(JSON.stringify({ ok: true }));

    await postEvaluation(PAYLOAD);

    expect(fetch).toHaveBeenCalledWith("/api/avaliacoes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(PAYLOAD),
    });
  });

  it("passes typed replies through, success and failure", async () => {
    replyWith(JSON.stringify({ ok: true }));
    expect(await postEvaluation(PAYLOAD)).toEqual({ ok: true });

    const expired = {
      ok: false,
      reason: "session_expired",
      error: "Sua sessão expirou.",
    };
    replyWith(JSON.stringify(expired), 401);
    expect(await postEvaluation(PAYLOAD)).toEqual(expired);
  });

  it("turns a dropped connection into a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    expect(await postEvaluation(PAYLOAD)).toMatchObject({
      ok: false,
      reason: "network",
    });
  });

  it("turns a platform error page into a network failure", async () => {
    replyWith("<html>504 Gateway Timeout</html>", 504);

    expect(await postEvaluation(PAYLOAD)).toMatchObject({
      ok: false,
      reason: "network",
    });
  });

  it("does not trust a JSON body that is not a typed reply", async () => {
    replyWith(JSON.stringify({ ok: false, reason: "whatever", error: "x" }), 500);

    expect(await postEvaluation(PAYLOAD)).toMatchObject({ reason: "network" });
  });
});
