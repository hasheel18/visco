import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createHealthController } from "../../src/controllers/health.js";

function createResponse() {
  return {
    statusCode: null,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
}

describe("createHealthController", () => {
  it("returns a request handler function", () => {
    const controller = createHealthController({
      serviceName: "visco",
      environment: "test",
    });

    assert.equal(typeof controller, "function");
  });

  it("returns liveness-only JSON without database or dependency claims", () => {
    const controller = createHealthController({
      serviceName: "visco",
      environment: "test",
    });
    const response = createResponse();

    controller({}, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(Object.keys(response.payload).sort(), [
      "environment",
      "service",
      "status",
      "timestamp",
    ]);
    assert.equal(response.payload.service, "visco");
    assert.equal(response.payload.status, "ok");
    assert.equal(response.payload.environment, "test");
    assert.equal(
      new Date(response.payload.timestamp).toISOString(),
      response.payload.timestamp,
    );
    assert.equal(JSON.stringify(response.payload).includes("database"), false);
  });

  it("reflects the configured environment", () => {
    const controller = createHealthController({
      serviceName: "visco",
      environment: "production",
    });
    const response = createResponse();

    controller({}, response);

    assert.equal(response.payload.environment, "production");
  });
});
