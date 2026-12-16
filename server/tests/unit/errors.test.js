import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  apiNotFoundHandler,
  errorHandler,
  notFoundHandler,
} from "../../src/middleware/errors.js";

function createResponse({ headersSent = false } = {}) {
  const response = {
    statusCode: null,
    payload: null,
    headersSent,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
  return response;
}

function createRequest(environment = "test") {
  return { app: { locals: { config: { environment } } } };
}

describe("not found handlers", () => {
  it("returns the API-specific JSON 404", () => {
    const response = createResponse();

    apiNotFoundHandler({}, response);

    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.payload, {
      error: { code: "NOT_FOUND", message: "API endpoint not found." },
    });
  });

  it("returns the generic JSON 404", () => {
    const response = createResponse();

    notFoundHandler({}, response);

    assert.equal(response.statusCode, 404);
    assert.deepEqual(response.payload, {
      error: { code: "NOT_FOUND", message: "Resource not found." },
    });
  });
});

describe("errorHandler", () => {
  it("maps malformed JSON to 400 INVALID_JSON", () => {
    const response = createResponse();

    errorHandler(
      { type: "entity.parse.failed" },
      createRequest(),
      response,
      () => {},
    );

    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.payload, {
      error: { code: "INVALID_JSON", message: "Malformed JSON body." },
    });
  });

  it("maps oversized bodies to 413 PAYLOAD_TOO_LARGE", () => {
    const response = createResponse();

    errorHandler(
      { type: "entity.too.large" },
      createRequest(),
      response,
      () => {},
    );

    assert.equal(response.statusCode, 413);
    assert.deepEqual(response.payload, {
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body is too large.",
      },
    });
  });

  it("maps explicit 404 errors to NOT_FOUND", () => {
    const response = createResponse();

    errorHandler({ statusCode: 404 }, createRequest(), response, () => {});

    assert.equal(response.statusCode, 404);
    assert.equal(response.payload.error.code, "NOT_FOUND");
  });

  it("maps other 4xx errors to BAD_REQUEST", () => {
    const response = createResponse();

    errorHandler({ status: 422 }, createRequest(), response, () => {});

    assert.equal(response.statusCode, 422);
    assert.deepEqual(response.payload, {
      error: {
        code: "BAD_REQUEST",
        message: "Request could not be processed.",
      },
    });
  });

  it("maps unexpected errors to a safe 500 without leaking details", () => {
    const response = createResponse();
    const secret = "SUPER_SECRET_DETAIL";

    errorHandler(
      new Error(secret),
      createRequest("production"),
      response,
      () => {},
    );

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.payload, {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
    assert.equal(JSON.stringify(response.payload).includes(secret), false);
  });

  it("falls back to 500 for invalid status values", () => {
    const response = createResponse();

    errorHandler(
      { statusCode: "not-a-status" },
      createRequest(),
      response,
      () => {},
    );

    assert.equal(response.statusCode, 500);
    assert.equal(response.payload.error.code, "INTERNAL_ERROR");
  });

  it("delegates to next when headers were already sent", () => {
    const response = createResponse({ headersSent: true });
    const error = new Error("late failure");
    const calls = [];

    errorHandler(error, createRequest(), response, (value) =>
      calls.push(value),
    );

    assert.deepEqual(calls, [error]);
    assert.equal(response.payload, null);
  });
});
