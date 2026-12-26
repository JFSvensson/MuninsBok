import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ApiError } from "./api";
import { beginSessionTransition, clearTokens, getAccessToken, setTokens } from "./auth-storage";

describe("ApiError", () => {
  it("creates error with status, code and message", () => {
    const error = new ApiError(404, "NOT_FOUND", "Organization not found");

    expect(error.status).toBe(404);
    expect(error.code).toBe("NOT_FOUND");
    expect(error.message).toBe("Organization not found");
    expect(error.name).toBe("ApiError");
  });

  it("is instance of Error", () => {
    const error = new ApiError(500, "INTERNAL", "Server error");
    expect(error).toBeInstanceOf(Error);
  });

  describe("isNotFound", () => {
    it("returns true for 404", () => {
      expect(new ApiError(404, "NOT_FOUND", "").isNotFound).toBe(true);
    });

    it("returns false for non-404", () => {
      expect(new ApiError(400, "BAD_REQUEST", "").isNotFound).toBe(false);
      expect(new ApiError(500, "INTERNAL", "").isNotFound).toBe(false);
    });
  });

  describe("isValidationError", () => {
    it("returns true for 400", () => {
      expect(new ApiError(400, "BAD_REQUEST", "").isValidationError).toBe(true);
    });

    it("returns false for non-400", () => {
      expect(new ApiError(404, "NOT_FOUND", "").isValidationError).toBe(false);
      expect(new ApiError(500, "INTERNAL", "").isValidationError).toBe(false);
    });
  });

  describe("isServerError", () => {
    it("returns true for 500+", () => {
      expect(new ApiError(500, "INTERNAL", "").isServerError).toBe(true);
      expect(new ApiError(502, "BAD_GATEWAY", "").isServerError).toBe(true);
      expect(new ApiError(503, "UNAVAILABLE", "").isServerError).toBe(true);
    });

    it("returns false for client errors", () => {
      expect(new ApiError(400, "BAD_REQUEST", "").isServerError).toBe(false);
      expect(new ApiError(404, "NOT_FOUND", "").isServerError).toBe(false);
      expect(new ApiError(422, "UNPROCESSABLE", "").isServerError).toBe(false);
    });
  });

  describe("isUnauthorized", () => {
    it("returns true for 401", () => {
      expect(new ApiError(401, "UNAUTHORIZED", "").isUnauthorized).toBe(true);
    });

    it("returns false for non-401", () => {
      expect(new ApiError(400, "BAD_REQUEST", "").isUnauthorized).toBe(false);
      expect(new ApiError(403, "FORBIDDEN", "").isUnauthorized).toBe(false);
    });
  });

  describe("isForbidden", () => {
    it("returns true for 403", () => {
      expect(new ApiError(403, "FORBIDDEN", "").isForbidden).toBe(true);
    });

    it("returns false for non-403", () => {
      expect(new ApiError(401, "UNAUTHORIZED", "").isForbidden).toBe(false);
      expect(new ApiError(404, "NOT_FOUND", "").isForbidden).toBe(false);
    });
  });
});

describe("fetchJson", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearTokens();
  });

  it("throws ApiError on non-ok response", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 404,
      json: () => Promise.resolve({ error: "Not found" }),
    });

    // Import dynamically to use mocked fetch
    const { api } = await import("./api");

    await expect(api.getOrganizations()).rejects.toThrow(ApiError);
  });

  it("returns parsed JSON on success", async () => {
    const mockData = { data: [{ id: "1", name: "Test" }] };
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(mockData),
    });

    const { api } = await import("./api");
    const result = await api.getOrganizations();

    expect(result).toEqual(mockData);
  });

  it("does not refresh an old request after a different user logs in", async () => {
    let respond: (response: Response) => void = () => {
      throw new Error("Missing resolver");
    };
    vi.mocked(globalThis.fetch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          respond = resolve;
        }),
    );
    setTokens("user-a", { newSession: true });
    const { api } = await import("./api");
    const request = api.getOrganizations();
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalledOnce());
    setTokens("user-b", { newSession: true });
    respond(new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }));

    await expect(request).rejects.toBeInstanceOf(ApiError);
    expect(globalThis.fetch).toHaveBeenCalledOnce();
    expect(getAccessToken()).toBe("user-b");
  });

  it.each([true, false])(
    "ignores a pending old-session refresh (success: %s)",
    async (succeeds) => {
      let respond: (response: Response) => void = () => {
        throw new Error("Missing resolver");
      };
      vi.mocked(globalThis.fetch)
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              respond = resolve;
            }),
        );
      setTokens("user-a", { newSession: true });
      const { api } = await import("./api");
      const request = api.getOrganizations();
      await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2));
      setTokens("user-b", { newSession: true });
      respond(
        succeeds
          ? new Response(JSON.stringify({ data: { accessToken: "refreshed-a" } }), { status: 200 })
          : new Response(null, { status: 401 }),
      );

      await expect(request).rejects.toBeInstanceOf(ApiError);
      expect(getAccessToken()).toBe("user-b");
      expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    },
  );

  it("does not start a refresh while a new login is in progress", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
    );
    const endTransition = beginSessionTransition();
    try {
      const { api } = await import("./api");
      await expect(api.getOrganizations()).rejects.toBeInstanceOf(ApiError);
      expect(globalThis.fetch).toHaveBeenCalledOnce();
    } finally {
      endTransition();
    }
  });

  it("waits for an in-flight refresh response before a new session", async () => {
    let respond: (response: Response) => void = () => {
      throw new Error("Missing resolver");
    };
    vi.mocked(globalThis.fetch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          respond = resolve;
        }),
    );
    const { api, waitForPendingRefreshes } = await import("./api");
    const refresh = api.refreshTokens();
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalledOnce());
    const finished = vi.fn();
    const waiting = waitForPendingRefreshes().then(finished);
    await Promise.resolve();
    expect(finished).not.toHaveBeenCalled();
    respond(new Response(JSON.stringify({ data: { accessToken: "old" } }), { status: 200 }));
    await refresh;
    await waiting;
    expect(finished).toHaveBeenCalledOnce();
  });
});
