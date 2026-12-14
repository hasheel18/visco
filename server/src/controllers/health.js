export function createHealthController(config) {
  return function healthController(_request, response) {
    response.status(200).json({
      service: config.serviceName,
      status: "ok",
      environment: config.environment,
      timestamp: new Date().toISOString(),
    });
  };
}
