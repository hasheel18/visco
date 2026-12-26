import { hasVerifiedSession } from "./session.js";

export function requireVerifiedAdminSession(request, response, next) {
  if (!hasVerifiedSession(request.session)) {
    return response.status(401).json({
      error: {
        code: "UNAUTHORIZED",
        message: "Administrator authentication is required.",
      },
    });
  }
  return next();
}
