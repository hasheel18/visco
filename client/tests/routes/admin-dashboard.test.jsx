import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";

import AdminLayout, {
  HydrateFallback,
  meta,
} from "../../app/layouts/admin.jsx";
import Dashboard from "../../app/routes/admin/dashboard.jsx";

const session = {
  id: 9,
  adminId: 1,
  totpVerifiedAt: "2026-12-24T10:00:00.000Z",
  lastActivityAt: "2026-12-24T10:00:00.000Z",
  expiresAt: "2026-12-24T22:00:00.000Z",
};

function createAdminStub(authenticated) {
  return createRoutesStub([
    {
      path: "admin",
      Component: AdminLayout,
      loader: () => ({
        authenticated,
        session: authenticated ? session : null,
        csrfToken: "test-csrf-token",
      }),
      children: [
        { index: true, Component: Dashboard },
        { path: "login", Component: () => <p>LOGIN_PAGE_MARKER</p> },
      ],
    },
  ]);
}

test("authenticated admin dashboard renders the safe session DTO and sign-out control", async () => {
  const Stub = createAdminStub(true);
  render(<Stub initialEntries={["/admin"]} />);

  expect(
    await screen.findByRole("heading", { name: /admin dashboard/i }),
  ).toBeInTheDocument();
  expect(screen.getByText("1")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /sign out/i })).toBeInTheDocument();
  expect(
    screen.getAllByRole("link", { name: /public site/i })[0],
  ).toHaveAttribute("href", "/");
  for (const link of screen.getAllByRole("link", { name: "Categories" })) {
    expect(link).toHaveAttribute("href", "/admin/categories");
  }
  for (const link of screen.getAllByRole("link", { name: "Equipment" })) {
    expect(link).toHaveAttribute("href", "/admin/equipment");
  }
  expect(
    screen.queryByText(/unauthenticated development placeholder/i),
  ).toBeNull();
});

test("unauthenticated admin request redirects to the login page", async () => {
  const Stub = createAdminStub(false);
  render(<Stub initialEntries={["/admin"]} />);

  expect(await screen.findByText("LOGIN_PAGE_MARKER")).toBeInTheDocument();
});

test("admin layout meta and hydration fallback use noindex and a loading state", () => {
  expect(meta()).toEqual([
    { title: "Visco — Administration" },
    { name: "robots", content: "noindex, nofollow" },
  ]);
  render(<HydrateFallback />);
  expect(
    screen.getByText(/loading administration session/i),
  ).toBeInTheDocument();
});
