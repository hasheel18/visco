import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { Outlet, createRoutesStub } from "react-router";

import AdminLogin from "../../app/routes/admin/login.jsx";
import AdminEnroll from "../../app/routes/admin/enroll.jsx";

afterEach(() => {
  vi.restoreAllMocks();
});

function jsonResponse(body, ok = true) {
  return { ok, status: ok ? 200 : 401, json: async () => body };
}

function createAuthStub(initialEntries, csrfToken = "initial-csrf") {
  const Stub = createRoutesStub([
    {
      path: "admin",
      Component: () => <Outlet context={{ csrfToken }} />,
      children: [
        { path: "login", Component: AdminLogin },
        { path: "enroll", Component: AdminEnroll },
        { index: true, Component: () => <p>AUTHENTICATED_DASHBOARD</p> },
      ],
    },
  ]);
  return function AuthStub() {
    return <Stub initialEntries={initialEntries} />;
  };
}

test("admin login completes password then TOTP and navigates to the dashboard", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      jsonResponse({
        challenge: "signed-challenge",
        expiresAt: "2026-12-24T10:05:00.000Z",
        csrfToken: "login-csrf",
      }),
    )
    .mockResolvedValueOnce(
      jsonResponse({
        authenticated: true,
        session: { adminId: 1 },
        csrfToken: "authed-csrf",
      }),
    );
  const Stub = createAuthStub(["/admin/login"]);
  render(<Stub />);
  const user = userEvent.setup();

  await user.type(screen.getByLabelText("Email"), "owner@example.test");
  await user.type(
    screen.getByLabelText("Password"),
    "correct-horse-battery-staple-15",
  );
  await user.click(screen.getByRole("button", { name: /continue to totp/i }));

  expect(await screen.findByLabelText("TOTP code")).toBeInTheDocument();
  expect(fetchMock.mock.calls[0][1].headers["X-CSRF-Token"]).toBe(
    "initial-csrf",
  );

  await user.type(screen.getByLabelText("TOTP code"), "123456");
  await user.click(screen.getByRole("button", { name: /^sign in$/i }));

  expect(
    await screen.findByText("AUTHENTICATED_DASHBOARD"),
  ).toBeInTheDocument();
  expect(fetchMock.mock.calls[1][1].headers["X-CSRF-Token"]).toBe("login-csrf");
});

test("admin login shows a safe error when credentials are rejected", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
    jsonResponse(
      {
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password.",
        },
      },
      false,
    ),
  );
  const Stub = createAuthStub(["/admin/login"]);
  render(<Stub />);
  const user = userEvent.setup();

  await user.type(screen.getByLabelText("Email"), "owner@example.test");
  await user.type(screen.getByLabelText("Password"), "wrong-password-15");
  await user.click(screen.getByRole("button", { name: /continue to totp/i }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Invalid email or password.",
  );
  expect(screen.queryByLabelText("TOTP code")).toBeNull();
});

test("admin enrollment starts with the invitation and completes after TOTP verification", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      jsonResponse({
        confirmChallenge: "confirm-challenge-token",
        otpauthUri: "otpauth://totp/Visco:owner@example.test?secret=ABCD",
        qrSvg: '<svg aria-label="qr"></svg>',
        expiresAt: "2026-12-24T10:05:00.000Z",
        csrfToken: "enroll-csrf",
      }),
    )
    .mockResolvedValueOnce(
      jsonResponse({ enrolled: true, csrfToken: "post-enroll-csrf" }),
    );
  const Stub = createAuthStub(["/admin/enroll?token=invitation-token"]);
  render(<Stub />);
  const user = userEvent.setup();

  expect(screen.getByLabelText("Enrollment invitation")).toHaveValue(
    "invitation-token",
  );
  await user.type(screen.getByLabelText("Email"), "owner@example.test");
  await user.type(
    screen.getByLabelText("Password"),
    "correct-horse-battery-staple-15",
  );
  await user.click(screen.getByRole("button", { name: /start enrollment/i }));

  expect(
    await screen.findByLabelText("TOTP enrollment QR code"),
  ).toBeInTheDocument();
  expect(fetchMock.mock.calls[0][1].headers["X-CSRF-Token"]).toBe(
    "initial-csrf",
  );

  await user.type(screen.getByLabelText("TOTP code"), "654321");
  await user.click(
    screen.getByRole("button", { name: /complete enrollment/i }),
  );

  await waitFor(() => {
    expect(fetchMock.mock.calls[1][1].headers["X-CSRF-Token"]).toBe(
      "enroll-csrf",
    );
  });
  expect(
    await screen.findByRole("heading", { name: /admin sign in/i }),
  ).toBeInTheDocument();
});
