import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { startTestApp } from "../support/test-app.js";

async function withApp(options, run) {
  const app = await startTestApp(options);
  try {
    return await run(app);
  } finally {
    await app.close();
  }
}

describe("API integration", () => {
  it("GET /api/health returns liveness-only JSON", async () => {
    await withApp({}, async ({ baseUrl }) => {
      const response = await fetch(`${baseUrl}/api/health`);

      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-powered-by"), null);
      const body = await response.json();
      assert.deepEqual(Object.keys(body).sort(), [
        "environment",
        "service",
        "status",
        "timestamp",
      ]);
      assert.equal(body.service, "visco");
      assert.equal(body.status, "ok");
      assert.equal(body.environment, "test");
      assert.equal(new Date(body.timestamp).toISOString(), body.timestamp);
    });
  });

  it("unknown API routes return the API JSON 404 for GET and POST", async () => {
    await withApp({}, async ({ baseUrl }) => {
      for (const method of ["GET", "POST"]) {
        const response = await fetch(`${baseUrl}/api/does-not-exist`, {
          method,
        });
        assert.equal(response.status, 404);
        assert.deepEqual(await response.json(), {
          error: { code: "NOT_FOUND", message: "API endpoint not found." },
        });
      }
    });
  });

  it("malformed JSON returns 400 INVALID_JSON", async () => {
    await withApp({}, async ({ baseUrl }) => {
      const response = await fetch(`${baseUrl}/api/health`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{",
      });

      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), {
        error: { code: "INVALID_JSON", message: "Malformed JSON body." },
      });
    });
  });

  it("oversized JSON returns 413 PAYLOAD_TOO_LARGE", async () => {
    await withApp({ jsonBodyLimit: "1kb" }, async ({ baseUrl }) => {
      const response = await fetch(`${baseUrl}/api/health`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ data: "x".repeat(2048) }),
      });

      assert.equal(response.status, 413);
      assert.deepEqual(await response.json(), {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: "Request body is too large.",
        },
      });
    });
  });

  it("unknown non-API routes return the generic JSON 404", async () => {
    await withApp({}, async ({ baseUrl }) => {
      const response = await fetch(`${baseUrl}/not-an-api-route`);

      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), {
        error: { code: "NOT_FOUND", message: "Resource not found." },
      });
    });
  });
});
