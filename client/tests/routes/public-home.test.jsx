import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";

import AdminLayout from "../../app/layouts/admin.jsx";
import PublicLayout from "../../app/layouts/public.jsx";
import Dashboard from "../../app/routes/admin/dashboard.jsx";
import Home, { loader, meta } from "../../app/routes/public/home.jsx";

// createRoutesStub does not execute a stub route's clientLoader, so the admin
// route receives equivalent synthetic data through a loader for rendering.
const adminLoader = () => ({
  status: "ADMIN_CLIENT_VERIFICATION_READY",
  source: "synthetic",
});

function createAppStub() {
  return createRoutesStub([
    {
      Component: PublicLayout,
      children: [{ index: true, Component: Home, loader }],
    },
    {
      path: "admin",
      Component: AdminLayout,
      children: [{ index: true, Component: Dashboard, loader: adminLoader }],
    },
  ]);
}

test("public home renders verification data and navigation", async () => {
  const Stub = createAppStub();
  render(<Stub initialEntries={["/"]} />);

  expect(
    await screen.findByRole("heading", {
      name: /public ssr foundation verification/i,
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/PUBLIC_SERVER_VERIFICATION_DATA \(synthetic\)/),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", {
      name: /open admin verification placeholder/i,
    }),
  ).toHaveAttribute("href", "/admin");
  expect(
    screen.getByRole("link", { name: /skip to content/i }),
  ).toBeInTheDocument();
});

test("public home navigation opens the admin placeholder", async () => {
  const user = userEvent.setup();
  const Stub = createAppStub();
  render(<Stub initialEntries={["/"]} />);

  await user.click(
    await screen.findByRole("link", {
      name: /open admin verification placeholder/i,
    }),
  );

  expect(
    await screen.findByRole("heading", {
      name: /admin foundation verification/i,
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText("ADMIN_CLIENT_VERIFICATION_READY"),
  ).toBeInTheDocument();
});

test("public home loader and meta expose the SSR verification contract", async () => {
  await expect(loader()).resolves.toEqual({
    verification: "PUBLIC_SERVER_VERIFICATION_DATA",
    source: "synthetic",
  });
  expect(meta()).toEqual([{ title: "Visco — Public SSR verification" }]);
});
