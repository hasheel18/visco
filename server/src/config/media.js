const sizePattern = /^\d+(kb|mb)$/i;
const cloudNamePattern = /^[A-Za-z0-9_-]{1,100}$/;
const folderPattern = /^[A-Za-z0-9_/-]{1,100}$/;

export const maxImageBytes = 10 * 1024 * 1024;
export const maxImagesPerEquipment = 10;

function readOptional(name, env) {
  const value = env?.[name];
  return value === undefined || String(value).trim() === ""
    ? null
    : String(value).trim();
}

function parseBodyLimit(value, name) {
  const normalized = String(value).trim().toLowerCase();
  if (!sizePattern.test(normalized)) {
    throw new Error(`${name} must be a size such as 14mb.`);
  }
  const amount = Number(normalized.slice(0, -2));
  const bytes = normalized.endsWith("mb")
    ? amount * 1024 * 1024
    : amount * 1024;
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 1024 * 1024 ||
    bytes > 32 * 1024 * 1024
  ) {
    throw new Error(`${name} must be between 1mb and 32mb.`);
  }
  return normalized;
}

export function loadMediaConfig(env = process.env) {
  const environment = String(env?.NODE_ENV ?? "development").toLowerCase();
  const cloudName = readOptional("CLOUDINARY_CLOUD_NAME", env);
  const apiKey = readOptional("CLOUDINARY_API_KEY", env);
  const apiSecret = readOptional("CLOUDINARY_API_SECRET", env);
  const rawFolder = readOptional("CLOUDINARY_UPLOAD_FOLDER", env);
  const folder =
    rawFolder === null ? null : rawFolder.replace(/^\/+|\/+$/g, "");

  if (cloudName !== null && !cloudNamePattern.test(cloudName)) {
    throw new Error("CLOUDINARY_CLOUD_NAME is invalid.");
  }
  if (folder !== null && (folder.length === 0 || !folderPattern.test(folder))) {
    throw new Error("CLOUDINARY_UPLOAD_FOLDER is invalid.");
  }

  const uploadBodyLimit = parseBodyLimit(
    readOptional("MEDIA_UPLOAD_BODY_LIMIT", env) ?? "14mb",
    "MEDIA_UPLOAD_BODY_LIMIT",
  );
  const configured =
    cloudName !== null && apiKey !== null && apiSecret !== null;

  if (environment === "production" && !configured) {
    throw new Error(
      "CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET are required in production.",
    );
  }

  return Object.freeze({
    cloudName,
    apiKey,
    apiSecret,
    folder,
    uploadBodyLimit,
    maxImageBytes,
    maxImagesPerEquipment,
    configured,
  });
}
