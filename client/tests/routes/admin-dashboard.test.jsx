import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";

import AdminLayout from "../../app/layouts/admin.jsx";
import Dashboard, {
  clientLoader,
  HydrateFallback,
  meta,
} from "../../app/routes/admin/dashboard.jsx";

// createRoutesStub ignores a stub route's clientLoader, so supply the same
// synthetic data through a loader for the rendering test.
const loader = () => ({
  status: "ADMIN_CLIENT_VERIFICATION_READY",
  source: "synthetic",
});

function createAdminStub() {
  return createRoutesStub([
    {
      path: "admin",
      Component: AdminLayout,
      children: [{ index: true, Component: Dashboard, loader }],
    },
  ]);
}

test("admin dashboard renders verification UI and development warning", async () => {
  const Stub = createAdminStub();
  render(<Stub initialEntries={["/admin"]} />);

  expect(
    await screen.findByRole("heading", {
      name: /admin foundation verification/i,
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText("ADMIN_CLIENT_VERIFICATION_READY"),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/unauthenticated development placeholder/i),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: /return to public verification/i }),
  ).toHaveAttribute("href", "/");
});

test("admin clientLoader and meta expose the verification and noindex contracts", async () => {
  await expect(clientLoader()).resolves.toEqual({
    status: "ADMIN_CLIENT_VERIFICATION_READY",
    source: "synthetic",
  });
  expect(meta()).toEqual([
    { title: "Visco — Admin foundation verification" },
    { name: "robots", content: "noindex, nofollow" },
  ]);
});

test("admin hydration fallback renders its verification marker", () => {
  render(<HydrateFallback />);
  expect(screen.getByText("ADMIN_FALLBACK_VERIFICATION")).toBeInTheDocument();
});
