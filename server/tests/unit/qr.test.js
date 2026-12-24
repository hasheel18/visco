import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildOtpauthUri,
  generateTotpSecret,
} from "../../src/security/totp.js";
import { renderEnrollmentQr } from "../../src/security/qr.js";

describe("enrollment QR generation", () => {
  it("renders an SVG for an otpauth URI", async () => {
    const uri = buildOtpauthUri({
      accountName: "user@example.com",
      secret: generateTotpSecret(),
    });
    const svg = await renderEnrollmentQr(uri);

    assert.equal(svg.startsWith("<svg"), true);
    assert.equal(svg.includes("</svg>"), true);
  });

  it("rejects invalid URIs without echoing secret material", async () => {
    await assert.rejects(() => renderEnrollmentQr("https://example.test"), {
      message: "Enrollment URI is invalid.",
    });
  });
});
