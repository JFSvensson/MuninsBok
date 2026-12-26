import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { clearTokens, getAccessToken } from "../auth-storage";
import { renderWithProviders } from "../test/test-utils";
import { AuthProvider, useAuth } from "./AuthContext";
import { OrganizationProvider, useOrganization } from "./OrganizationContext";

const userA = { id: "a", email: "a@example.com", name: "A" };
const userB = { id: "b", email: "b@example.com", name: "B" };
const orgA = {
  id: "org-a",
  name: "Organisation A",
  orgNumber: "1234567890",
  fiscalYearStartMonth: 1,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};
const yearA = {
  id: "year-a",
  organizationId: "org-a",
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  isClosed: false,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};

function OrganizationState() {
  const { organization, fiscalYear, organizations } = useOrganization();
  return (
    <div>
      <div data-testid="organizations">{organizations.map((org) => org.name).join(",")}</div>
      <div data-testid="selected">{organization?.name ?? "none"}</div>
      <div data-testid="year">{fiscalYear?.id ?? "none"}</div>
    </div>
  );
}

function TestApp() {
  const { user, isLoading, login, register, logout } = useAuth();
  if (isLoading) return <div>Loading</div>;
  return (
    <>
      <div data-testid="user">{user?.id ?? "none"}</div>
      <button onClick={() => void login("a@example.com", "password")}>Login A</button>
      <button onClick={() => void login("b@example.com", "password")}>Login B</button>
      <button onClick={() => void register("b@example.com", "B", "password")}>Register B</button>
      <button onClick={logout}>Logout</button>
      {user && (
        <OrganizationProvider>
          <OrganizationState />
        </OrganizationProvider>
      )}
    </>
  );
}

describe("authentication and organization cache", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    clearTokens();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 300_000 } },
    });
    vi.spyOn(api, "refreshTokens").mockRejectedValue(new Error("No session"));
    vi.spyOn(api, "login").mockImplementation(async (email) => ({
      data: {
        accessToken: email.startsWith("a") ? "token-a" : "token-b",
        user: email.startsWith("a") ? userA : userB,
      },
    }));
    vi.spyOn(api, "register").mockResolvedValue({ data: { accessToken: "token-b", user: userB } });
    vi.spyOn(api, "logout").mockResolvedValue(undefined);
    vi.spyOn(api, "getOrganizations").mockImplementation(async () => ({
      data: getAccessToken() === "token-a" ? [orgA] : [],
    }));
    vi.spyOn(api, "getFiscalYears").mockResolvedValue({ data: [yearA] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearTokens();
    queryClient.clear();
  });

  async function start() {
    const user = userEvent.setup();
    renderWithProviders(
      <AuthProvider>
        <TestApp />
      </AuthProvider>,
      { queryClient },
    );
    await screen.findByText("Login A");
    return user;
  }

  it("removes cached user data when logging out and registering another user", async () => {
    const user = await start();
    await user.click(screen.getByText("Login A"));
    await waitFor(() =>
      expect(screen.getByTestId("organizations")).toHaveTextContent("Organisation A"),
    );
    await waitFor(() => expect(screen.getByTestId("year")).toHaveTextContent("year-a"));
    queryClient.setQueryData(["private-data", "org-a"], "secret");

    await user.click(screen.getByText("Logout"));
    expect(api.logout).toHaveBeenCalledWith("token-a");
    expect(queryClient.getQueryData(["private-data", "org-a"])).toBeUndefined();
    await user.click(screen.getByText("Register B"));
    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("b"));
    await waitFor(() => expect(api.getOrganizations).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("organizations")).toBeEmptyDOMElement();
    expect(screen.getByTestId("selected")).toHaveTextContent("none");
    expect(screen.getByTestId("year")).toHaveTextContent("none");
  });

  it("resets selected organization and year when switching users without logout", async () => {
    const user = await start();
    await user.click(screen.getByText("Login A"));
    await waitFor(() => expect(screen.getByTestId("year")).toHaveTextContent("year-a"));
    await user.click(screen.getByText("Login B"));
    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("b"));
    await waitFor(() => expect(api.getOrganizations).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("organizations")).toBeEmptyDOMElement();
    expect(screen.getByTestId("selected")).toHaveTextContent("none");
    expect(screen.getByTestId("year")).toHaveTextContent("none");
  });

  it("clears all cached data when the session expires", async () => {
    const user = await start();
    await user.click(screen.getByText("Login A"));
    await waitFor(() =>
      expect(screen.getByTestId("organizations")).toHaveTextContent("Organisation A"),
    );
    queryClient.setQueryData(["private-data"], "secret");
    act(() => clearTokens({ notify: true }));
    expect(screen.getByTestId("user")).toHaveTextContent("none");
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .every((query) => query.state.data === undefined),
    ).toBe(true);
  });

  it("does not restore data from a pending query after a user switch", async () => {
    let resolveA: (value: Awaited<ReturnType<typeof api.getOrganizations>>) => void = () => {
      throw new Error("Missing query resolver");
    };
    vi.mocked(api.getOrganizations).mockImplementation(() =>
      getAccessToken() === "token-a"
        ? new Promise((resolve) => {
            resolveA = resolve;
          })
        : Promise.resolve({ data: [] }),
    );
    const user = await start();
    await user.click(screen.getByText("Login A"));
    await waitFor(() => expect(api.getOrganizations).toHaveBeenCalledTimes(1));
    await user.click(screen.getByText("Login B"));
    await waitFor(() => expect(api.getOrganizations).toHaveBeenCalledTimes(2));
    await act(async () => resolveA({ data: [orgA] }));
    expect(screen.getByTestId("organizations")).toBeEmptyDOMElement();
    expect(queryClient.getQueryData(["organizations", "a"])).toBeUndefined();
  });

  it("does not restore data from a pending query after session expiry", async () => {
    let resolveA: (value: Awaited<ReturnType<typeof api.getOrganizations>>) => void = () => {
      throw new Error("Missing query resolver");
    };
    vi.mocked(api.getOrganizations).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveA = resolve;
        }),
    );
    const user = await start();
    await user.click(screen.getByText("Login A"));
    await waitFor(() => expect(api.getOrganizations).toHaveBeenCalledOnce());
    act(() => clearTokens({ notify: true }));
    await act(async () => resolveA({ data: [orgA] }));
    expect(queryClient.getQueryData(["organizations", "a"])).toBeUndefined();
  });

  it("waits for logout to finish before starting a new login", async () => {
    let finishLogout: () => void = () => {
      throw new Error("Missing logout resolver");
    };
    vi.mocked(api.logout).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishLogout = resolve;
        }),
    );
    const user = await start();
    await user.click(screen.getByText("Login A"));
    await user.click(screen.getByText("Logout"));
    await user.click(screen.getByText("Login B"));
    expect(api.login).toHaveBeenCalledTimes(1);
    await act(async () => finishLogout());
    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("b"));
    expect(api.login).toHaveBeenCalledTimes(2);
  });

  it("does not overwrite a new login when session restoration finishes later", async () => {
    let finishRefresh: (value: Awaited<ReturnType<typeof api.refreshTokens>>) => void = () => {
      throw new Error("Missing refresh resolver");
    };
    vi.mocked(api.refreshTokens).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRefresh = resolve;
        }),
    );
    function LoginDuringRestore() {
      const { user, login } = useAuth();
      return (
        <>
          <div data-testid="user">{user?.id ?? "none"}</div>
          <button onClick={() => void login("b@example.com", "password")}>Login B</button>
        </>
      );
    }
    const user = userEvent.setup();
    renderWithProviders(
      <AuthProvider>
        <LoginDuringRestore />
      </AuthProvider>,
      { queryClient },
    );
    await user.click(screen.getByText("Login B"));
    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("b"));
    await act(async () => finishRefresh({ data: { accessToken: "old-token" } }));
    expect(getAccessToken()).toBe("token-b");
    expect(screen.getByTestId("user")).toHaveTextContent("b");
  });
});
