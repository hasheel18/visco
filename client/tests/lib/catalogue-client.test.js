import { afterEach, describe, expect, it, vi } from "vitest";

import {
  catalogueRequest,
  createCategory,
  listEquipment,
  putEquipmentPricing,
  readCsrfCookie,
} from "../../app/lib/catalogue-client.js";

afterEach(() => {
  vi.restoreAllMocks();
  document.cookie = "visco_csrf=; Path=/; Max-Age=0";
});

describe("catalogue client", () => {
  it("reads the current CSRF cookie", () => {
    expect(readCsrfCookie("other=1; visco_csrf=token.abc")).toBe("token.abc");
    document.cookie = "visco_csrf=fresh-token.xyz; Path=/";
    expect(readCsrfCookie()).toBe("fresh-token.xyz");
    expect(readCsrfCookie("visco_session=abc")).toBeNull();
  });

  it("sends same-origin GET requests with query parameters", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ items: [], total: 0 }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await listEquipment({
      includeArchived: "true",
      q: "excavator",
    });
    expect(result.ok).toBe(true);
    expect(result.data).toEqual({ items: [], total: 0 });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/admin/equipment?includeArchived=true&q=excavator",
      expect.objectContaining({ method: "GET", credentials: "same-origin" }),
    );
    expect(fetchMock.mock.calls[0][1].headers["X-CSRF-Token"]).toBeUndefined();
  });

  it("sends the current CSRF token and JSON body on writes", async () => {
    document.cookie = "visco_csrf=rotated-token.123; Path=/";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ id: 7 }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await createCategory({ name: "Excavators" });
    expect(result.ok).toBe(true);
    expect(result.status).toBe(201);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/admin/categories");
    expect(options.method).toBe("POST");
    expect(options.headers["Content-Type"]).toBe("application/json");
    expect(options.headers["X-CSRF-Token"]).toBe("rotated-token.123");
    expect(options.body).toBe('{"name":"Excavators"}');
  });

  it("maps API and network failures to safe error messages", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: async () => ({
          error: {
            code: "ARCHIVED_RECORD",
            message: "Archived equipment cannot be modified.",
          },
        }),
      }),
    );
    const rejected = await putEquipmentPricing(7, { rates: [] });
    expect(rejected.ok).toBe(false);
    expect(rejected.status).toBe(409);
    expect(rejected.error).toBe("Archived equipment cannot be modified.");

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const offline = await catalogueRequest("/categories");
    expect(offline.ok).toBe(false);
    expect(offline.status).toBe(0);
    expect(offline.error).toContain("Unable to reach the server");
  });
});
