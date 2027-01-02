import { createHash } from "node:crypto";

const providerTimeoutMs = 15000;
const publicIdPattern = /^[A-Za-z0-9_./-]{1,255}$/;

export class MediaProviderError extends Error {
  constructor(message = "Image provider request failed.") {
    super(message);
    this.name = "MediaProviderError";
  }
}

function hasControlCharacter(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0x7f || code < 0x20) {
      return true;
    }
  }
  return false;
}

function signParameters(parameters, apiSecret) {
  const canonical = Object.keys(parameters)
    .sort()
    .map((key) => `${key}=${parameters[key]}`)
    .join("&");
  return createHash("sha1").update(`${canonical}${apiSecret}`).digest("hex");
}

function timestamp() {
  return String(Math.floor(Date.now() / 1000));
}

export function createCloudinaryMediaProvider({ config }) {
  if (
    !config ||
    !config.configured ||
    typeof config.cloudName !== "string" ||
    typeof config.apiKey !== "string" ||
    typeof config.apiSecret !== "string"
  ) {
    // Configuration is validated by createCatalogueStack; a missing provider
    // must fail closed rather than silently pretending uploads succeeded.
    return Object.freeze({
      async upload() {
        throw new MediaProviderError("Image provider is not configured.");
      },
      async destroy() {
        throw new MediaProviderError("Image provider is not configured.");
      },
    });
  }

  const { cloudName, apiKey, apiSecret, folder } = config;
  const baseUrl = `https://api.cloudinary.com/v1_1/${cloudName}/image`;

  function validateSecureUrl(value) {
    if (
      typeof value !== "string" ||
      value.length === 0 ||
      value.length > 500 ||
      hasControlCharacter(value)
    ) {
      return false;
    }
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      return false;
    }
    if (parsed.protocol !== "https:") {
      return false;
    }
    return (
      parsed.hostname === "res.cloudinary.com" ||
      parsed.hostname === `${cloudName}.cloudinary.com`
    );
  }

  async function callProvider(path, form) {
    let response;
    try {
      response = await fetch(`${baseUrl}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.timeout(providerTimeoutMs),
      });
    } catch {
      throw new MediaProviderError("Image provider is unavailable.");
    }
    if (!response.ok) {
      throw new MediaProviderError("Image provider rejected the request.");
    }
    try {
      return await response.json();
    } catch {
      throw new MediaProviderError(
        "Image provider returned an invalid response.",
      );
    }
  }

  async function upload({ bytes, contentType }) {
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
      throw new MediaProviderError("Image payload is invalid.");
    }
    const params = { timestamp: timestamp(), overwrite: "false" };
    if (folder !== null) {
      params.folder = folder;
    }
    const dataUri = `data:${contentType};base64,${bytes.toString("base64")}`;
    const form = {
      ...params,
      api_key: apiKey,
      file: dataUri,
      signature: signParameters(params, apiSecret),
    };
    const payload = await callProvider("upload", form);
    if (
      !validateSecureUrl(payload?.secure_url) ||
      typeof payload?.public_id !== "string" ||
      !publicIdPattern.test(payload.public_id)
    ) {
      throw new MediaProviderError("Image provider returned an invalid asset.");
    }
    return Object.freeze({
      publicUrl: payload.secure_url,
      providerPublicId: payload.public_id,
    });
  }

  async function destroy({ providerPublicId }) {
    if (
      typeof providerPublicId !== "string" ||
      !publicIdPattern.test(providerPublicId)
    ) {
      throw new MediaProviderError("Image identifier is invalid.");
    }
    const params = {
      public_id: providerPublicId,
      timestamp: timestamp(),
      invalidate: "true",
    };
    const form = {
      ...params,
      api_key: apiKey,
      signature: signParameters(params, apiSecret),
    };
    const payload = await callProvider("destroy", form);
    if (payload?.result !== "ok" && payload?.result !== "not found") {
      throw new MediaProviderError(
        "Image provider failed to delete the asset.",
      );
    }
  }

  return Object.freeze({ upload, destroy });
}
