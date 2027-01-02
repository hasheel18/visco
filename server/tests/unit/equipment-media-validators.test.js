import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { maxImageBytes } from "../../src/config/media.js";
import {
  matchesImageSignature,
  validateEmptyBody,
  validateImageUpload,
  validateOrderedIds,
} from "../../src/validators/equipment-media.js";
import { ValidationError } from "../../src/validators/catalogue.js";

function imageBytes(contentType, length = 64) {
  const buffer = Buffer.alloc(length, 0x41);
  if (contentType === "image/jpeg") {
    buffer[0] = 0xff;
    buffer[1] = 0xd8;
    buffer[2] = 0xff;
  } else if (contentType === "image/png") {
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(
      buffer,
      0,
    );
  } else {
    buffer.write("RIFF", 0, "ascii");
    buffer.write("WEBP", 8, "ascii");
  }
  return buffer;
}

function uploadBody(
  contentType = "image/png",
  bytes = imageBytes(contentType),
) {
  return {
    fileName: "excavator.png",
    contentType,
    dataBase64: bytes.toString("base64"),
  };
}

describe("equipment media validators", () => {
  it("validates JPEG, PNG and WebP magic bytes and exact base64", () => {
    for (const contentType of ["image/jpeg", "image/png", "image/webp"]) {
      const bytes = imageBytes(contentType);
      const result = validateImageUpload(uploadBody(contentType, bytes));
      assert.equal(result.contentType, contentType);
      assert.equal(result.fileName, "excavator.png");
      assert.ok(result.bytes.equals(bytes));
      assert.ok(matchesImageSignature(bytes, contentType));
    }
  });

  it("rejects mismatched signatures, invalid base64 and oversized payloads", () => {
    assert.throws(
      () =>
        validateImageUpload(uploadBody("image/png", imageBytes("image/jpeg"))),
      ValidationError,
    );
    assert.throws(
      () => validateImageUpload({ ...uploadBody(), dataBase64: "not base64!" }),
      ValidationError,
    );
    assert.throws(
      () =>
        validateImageUpload({
          ...uploadBody(),
          dataBase64: `${uploadBody().dataBase64}=`,
        }),
      ValidationError,
    );
    const oversized = imageBytes("image/png", maxImageBytes + 1);
    assert.throws(
      () => validateImageUpload(uploadBody("image/png", oversized)),
      ValidationError,
    );
    assert.throws(
      () =>
        validateImageUpload(uploadBody("image/gif", imageBytes("image/gif"))),
      ValidationError,
    );
  });

  it("rejects invalid names, unknown keys and null bodies", () => {
    assert.throws(
      () => validateImageUpload({ ...uploadBody(), fileName: "../secret.png" }),
      ValidationError,
    );
    assert.throws(
      () => validateImageUpload({ ...uploadBody(), fileName: "a/b.png" }),
      ValidationError,
    );
    assert.throws(
      () => validateImageUpload({ ...uploadBody(), extra: true }),
      ValidationError,
    );
    assert.throws(() => validateImageUpload(null), ValidationError);
    assert.throws(() => validateEmptyBody({ unexpected: 1 }), ValidationError);
    assert.deepEqual(validateEmptyBody({}), {});
  });

  it("validates distinct positive ordered identifiers", () => {
    assert.deepEqual(validateOrderedIds({ orderedIds: [] }), {
      orderedIds: [],
    });
    assert.deepEqual(validateOrderedIds({ orderedIds: [3, 1, 2] }), {
      orderedIds: [3, 1, 2],
    });
    assert.throws(
      () => validateOrderedIds({ orderedIds: [1, 1] }),
      ValidationError,
    );
    assert.throws(
      () => validateOrderedIds({ orderedIds: [0] }),
      ValidationError,
    );
    assert.throws(
      () => validateOrderedIds({ orderedIds: "1" }),
      ValidationError,
    );
  });
});
