import { toString } from "qrcode";

export async function renderEnrollmentQr(otpauthUri) {
  if (
    typeof otpauthUri !== "string" ||
    !otpauthUri.startsWith("otpauth://totp/")
  ) {
    throw new Error("Enrollment URI is invalid.");
  }
  return toString(otpauthUri, { type: "svg" });
}
