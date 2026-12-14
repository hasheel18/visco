import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config/index.js";

export async function startTestApp({ env = {}, jsonBodyLimit = "100kb" } = {}) {
  const config = loadConfig({
    NODE_ENV: "test",
    HOST: "127.0.0.1",
    PORT: "3001",
    JSON_BODY_LIMIT: jsonBodyLimit,
    ...env,
  });
  const app = createApp({ config, build: null });
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    instance.once("error", reject);
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function close() {
    if (!server.listening) {
      return;
    }
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }

  return { server, baseUrl, config, close };
}
