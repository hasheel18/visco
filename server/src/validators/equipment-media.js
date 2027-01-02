import { maxImageBytes, maxImagesPerEquipment } from "../config/media.js";
import {
  hasControlCharacter,
  requireObject,
  ValidationError,
} from "./catalogue.js";

export { maxImageBytes, maxImagesPerEquipment };

const allowedContentTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const fileNameMaxLength = 255;
const base64Pattern = /^[A-Za-z0-9+/]+={0,2}$/;
const pngSignature = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const maxBase64Length = Math.ceil(maxImageBytes / 3) * 4;

export function matchesImageSignature(bytes, contentType) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    return false;
  }
  if (contentType === "image/jpeg") {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }
  if (contentType === "image/png") {
    return (
      bytes.length >= pngSignature.length &&
      bytes.subarray(0, pngSignature.length).equals(pngSignature)
    );
  }
  if (contentType === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP"
    );
  }
  return false;
}

export function validateImageUpload(body) {
  const value = requireObject(body, ["fileName", "contentType", "dataBase64"]);
  if (
    typeof value.fileName !== "string" ||
    value.fileName.trim().length === 0 ||
    value.fileName.trim().length > fileNameMaxLength ||
    hasControlCharacter(value.fileName) ||
    value.fileName.includes("/") ||
    value.fileName.includes("\\") ||
    value.fileName.includes("..")
  ) {
    throw new ValidationError("Image file name is invalid.");
  }
  if (
    typeof value.contentType !== "string" ||
    !allowedContentTypes.has(value.contentType)
  ) {
    throw new ValidationError("Image content type is invalid.");
  }
  if (
    typeof value.dataBase64 !== "string" ||
    value.dataBase64.length === 0 ||
    value.dataBase64.length > maxBase64Length ||
    value.dataBase64.length % 4 !== 0 ||
    !base64Pattern.test(value.dataBase64)
  ) {
    throw new ValidationError("Image payload is invalid.");
  }
  const bytes = Buffer.from(value.dataBase64, "base64");
  if (
    bytes.length === 0 ||
    bytes.length > maxImageBytes ||
    bytes.toString("base64") !== value.dataBase64
  ) {
    throw new ValidationError("Image payload is invalid.");
  }
  if (!matchesImageSignature(bytes, value.contentType)) {
    throw new ValidationError("Image content does not match its type.");
  }
  return Object.freeze({
    fileName: value.fileName.trim(),
    contentType: value.contentType,
    bytes,
  });
}

export function validateOrderedIds(body) {
  const value = requireObject(body, ["orderedIds"]);
  if (!Array.isArray(value.orderedIds)) {
    throw new ValidationError("Ordered identifiers are invalid.");
  }
  const seen = new Set();
  const orderedIds = value.orderedIds.map((id) => {
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new ValidationError("Ordered identifier is invalid.");
    }
    if (seen.has(id)) {
      throw new ValidationError("Ordered identifiers must be distinct.");
    }
    seen.add(id);
    return id;
  });
  return Object.freeze({ orderedIds });
}

export function validateEmptyBody(body) {
  requireObject(body, []);
  return Object.freeze({});
}
