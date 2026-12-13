function sendJsonError(response, status, code, message) {
  response.status(status).json({ error: { code, message } });
}

function resolveStatus(error) {
  const status = error.statusCode ?? error.status;
  return Number.isInteger(status) && status >= 400 && status <= 599
    ? status
    : 500;
}

export function apiNotFoundHandler(_request, response) {
  sendJsonError(response, 404, "NOT_FOUND", "API endpoint not found.");
}

export function notFoundHandler(_request, response) {
  sendJsonError(response, 404, "NOT_FOUND", "Resource not found.");
}

export function errorHandler(error, request, response, next) {
  if (response.headersSent) {
    return next(error);
  }

  if (error.type === "entity.parse.failed") {
    return sendJsonError(response, 400, "INVALID_JSON", "Malformed JSON body.");
  }

  if (error.type === "entity.too.large") {
    return sendJsonError(
      response,
      413,
      "PAYLOAD_TOO_LARGE",
      "Request body is too large.",
    );
  }

  const status = resolveStatus(error);

  if (
    status >= 500 &&
    request.app?.locals?.config?.environment === "development"
  ) {
    console.error("[visco-server] request failed:", error.name, error.message);
  }

  if (status === 404) {
    return sendJsonError(response, status, "NOT_FOUND", "Resource not found.");
  }

  if (status < 500) {
    return sendJsonError(
      response,
      status,
      "BAD_REQUEST",
      "Request could not be processed.",
    );
  }

  return sendJsonError(
    response,
    status,
    "INTERNAL_ERROR",
    "An unexpected error occurred.",
  );
}
