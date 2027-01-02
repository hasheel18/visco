import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import {
  createCloudinaryMediaProvider,
  MediaProviderError,
} from "../../src/integrations/cloudinary-media.js";
import { loadMediaConfig } from "../../src/config/media.js";

const env = {
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "123456789012345",
  CLOUDINARY_API_SECRET: "synthetic-local-secret",
  CLOUDINARY_UPLOAD_FOLDER: "visco/equipment",
};

function expectedSignature(parameters) {
  const canonical = Object.keys(parameters)
    .sort()
    .map((key) => `${key}=${parameters[key]}`)
    .join("&");
  return createHash("sha1")
    .update(`${canonical}${env.CLOUDINARY_API_SECRET}`)
    .digest("hex");
}

function withFetchStub(handler, callback) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => handler(url, options);
  return Promise.resolve()
    .then(callback)
    .finally(() => {
      globalThis.fetch = original;
    });
}

describe("Cloudinary signed REST provider", () => {
  it("signs upload and destroy requests and validates the returned asset", async () => {
    const provider = createCloudinaryMediaProvider({
      config: loadMediaConfig({ ...env, NODE_ENV: "test" }),
    });
    const calls = [];
    await withFetchStub(
      async (url, options) => {
        calls.push({ url, body: new URLSearchParams(options.body) });
        if (url.endsWith("/upload")) {
          return {
            ok: true,
            json: async () => ({
              secure_url:
                "https://res.cloudinary.com/demo-cloud/image/upload/a.jpg",
              public_id: "visco/equipment/a",
            }),
          };
        }
        return { ok: true, json: async () => ({ result: "ok" }) };
      },
      async () => {
        const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
        const asset = await provider.upload({
          bytes,
          contentType: "image/png",
        });
        assert.equal(
          asset.publicUrl,
          "https://res.cloudinary.com/demo-cloud/image/upload/a.jpg",
        );
        assert.equal(asset.providerPublicId, "visco/equipment/a");

        await provider.destroy({ providerPublicId: asset.providerPublicId });
      },
    );

    assert.equal(calls.length, 2);
    assert.equal(
      calls[0].url,
      "https://api.cloudinary.com/v1_1/demo-cloud/image/upload",
    );
    const uploadForm = calls[0].body;
    assert.equal(uploadForm.get("api_key"), env.CLOUDINARY_API_KEY);
    assert.equal(uploadForm.get("folder"), "visco/equipment");
    assert.equal(uploadForm.get("overwrite"), "false");
    assert.equal(
      uploadForm.get("signature"),
      expectedSignature({
        folder: "visco/equipment",
        overwrite: "false",
        timestamp: uploadForm.get("timestamp"),
      }),
    );
    assert.match(uploadForm.get("file"), /^data:image\/png;base64,/);

    const destroyForm = calls[1].body;
    assert.equal(
      calls[1].url,
      "https://api.cloudinary.com/v1_1/demo-cloud/image/destroy",
    );
    assert.equal(
      destroyForm.get("signature"),
      expectedSignature({
        invalidate: "true",
        public_id: "visco/equipment/a",
        timestamp: destroyForm.get("timestamp"),
      }),
    );
  });

  it("maps provider failures and invalid responses to safe errors", async () => {
    const provider = createCloudinaryMediaProvider({
      config: loadMediaConfig({ ...env, NODE_ENV: "test" }),
    });
    const bytes = Buffer.from([0xff, 0xd8, 0xff]);
    await withFetchStub(
      async () => ({
        ok: false,
        json: async () => ({ error: { message: "secret provider detail" } }),
      }),
      async () => {
        await assert.rejects(
          provider.upload({ bytes, contentType: "image/jpeg" }),
          (error) =>
            error instanceof MediaProviderError &&
            error.message === "Image provider rejected the request.",
        );
      },
    );
    await withFetchStub(
      async () => ({
        ok: true,
        json: async () => ({
          secure_url: "https://evil.example.test/a.jpg",
          public_id: "a",
        }),
      }),
      async () => {
        await assert.rejects(
          provider.upload({ bytes, contentType: "image/jpeg" }),
          (error) =>
            error instanceof MediaProviderError &&
            error.message === "Image provider returned an invalid asset.",
        );
      },
    );
    await withFetchStub(
      async () => {
        throw new Error("network detail");
      },
      async () => {
        await assert.rejects(
          provider.destroy({ providerPublicId: "visco/equipment/a" }),
          (error) =>
            error instanceof MediaProviderError &&
            error.message === "Image provider is unavailable.",
        );
      },
    );
  });

  it("fails closed without credentials and requires them in production", async () => {
    const unconfigured = createCloudinaryMediaProvider({
      config: loadMediaConfig({ NODE_ENV: "test" }),
    });
    await assert.rejects(
      unconfigured.upload({
        bytes: Buffer.from([1]),
        contentType: "image/png",
      }),
      MediaProviderError,
    );
    assert.throws(
      () =>
        loadMediaConfig({
          ...env,
          NODE_ENV: "production",
          CLOUDINARY_API_SECRET: "",
        }),
      /required in production/,
    );
  });
});
