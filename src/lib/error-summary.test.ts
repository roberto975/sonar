import { describe, expect, it } from "vitest";

import { summarizeError } from "./error-summary";

/** Shaped like drizzle-orm's DrizzleQueryError: the message carries the
 *  query parameters, the driver error (with the SQLSTATE) is the cause. */
function drizzleQueryError(params: unknown[], code: string): Error {
  const driverError = Object.assign(new Error("driver message"), { code });
  return new Error(`Failed query: insert into "responses"\nparams: ${params.join(",")}`, {
    cause: driverError,
  });
}

describe("summarizeError", () => {
  it("keeps the SQLSTATE from the cause and nothing from the message", () => {
    const error = drizzleQueryError(["comentário sigiloso", 5], "42501");

    const summary = summarizeError(error);

    expect(summary).toEqual({ errorName: "Error", errorCode: "42501" });
    expect(JSON.stringify(summary)).not.toContain("sigiloso");
  });

  it("reads a code on the error itself (Node network errors)", () => {
    const error = Object.assign(new Error("socket hang up"), {
      code: "ECONNRESET",
    });

    expect(summarizeError(error)).toEqual({
      errorName: "Error",
      errorCode: "ECONNRESET",
    });
  });

  it("returns the name and no code for plain errors", () => {
    expect(summarizeError(new TypeError("x is undefined"))).toEqual({
      errorName: "TypeError",
      errorCode: null,
    });
  });

  it("ignores a code that looks like free text", () => {
    const error = Object.assign(new Error("boom"), {
      code: "fulano@empresa.com",
    });

    expect(summarizeError(error).errorCode).toBeNull();
  });

  it("describes a thrown non-Error by its type", () => {
    expect(summarizeError("texto lançado")).toEqual({
      errorName: "string",
      errorCode: null,
    });
  });

  it("stops on a cyclic cause chain", () => {
    const error = new Error("loop");
    error.cause = error;

    expect(summarizeError(error)).toEqual({
      errorName: "Error",
      errorCode: null,
    });
  });
});
