import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import EquipmentPricing from "../../app/routes/admin/equipment-pricing.jsx";

const mocks = vi.hoisted(() => ({
  getEquipment: vi.fn(),
  getEquipmentPricing: vi.fn(),
  putEquipmentPricing: vi.fn(),
}));

vi.mock("../../app/lib/catalogue-client.js", () => mocks);

const ok = (data) => ({ ok: true, status: 200, data, error: null });

const equipment = {
  id: 7,
  name: "Excavator",
  archivedAt: null,
};

const pricing = {
  pricingMode: "inquiry_only",
  currency: "LKR",
  rates: [],
};

function renderPricing(entry = "/admin/equipment/7/pricing") {
  const Stub = createRoutesStub([
    { path: "admin/equipment/:id/pricing", Component: EquipmentPricing },
  ]);
  return render(<Stub initialEntries={[entry]} />);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getEquipment.mockResolvedValue(ok(equipment));
  mocks.getEquipmentPricing.mockResolvedValue(ok(pricing));
  mocks.putEquipmentPricing.mockResolvedValue(
    ok({
      pricingMode: "rates",
      currency: "LKR",
      rates: [{ id: 1, period: "daily", amount: "1500.00", active: true }],
    }),
  );
});

describe("admin equipment pricing screen", () => {
  it("loads pricing, validates rates and saves exact decimal strings", async () => {
    const user = userEvent.setup();
    renderPricing();

    expect(await screen.findByText("Pricing — Excavator")).toBeInTheDocument();
    expect(screen.getByText("inquiry_only")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save pricing" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Add at least one active rate.",
    );
    expect(mocks.putEquipmentPricing).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Add rate" }));
    await user.selectOptions(screen.getByLabelText("Rate 1 period"), "daily");
    await user.type(screen.getByLabelText("Rate 1 amount"), "1500");
    await user.click(screen.getByRole("button", { name: "Save pricing" }));

    await waitFor(() =>
      expect(mocks.putEquipmentPricing).toHaveBeenCalledWith(7, {
        rates: [{ period: "daily", amount: "1500.00" }],
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Pricing saved.");
  });

  it("makes archived equipment pricing read-only and rejects invalid IDs", async () => {
    mocks.getEquipment.mockResolvedValue(
      ok({ ...equipment, archivedAt: "2026-12-27T10:00:00.000Z" }),
    );
    renderPricing();
    expect(
      await screen.findByText(/pricing is read-only/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save pricing" })).toBeNull();

    mocks.getEquipment.mockClear();
    mocks.getEquipmentPricing.mockClear();
    renderPricing("/admin/equipment/not-a-number/pricing");
    expect(
      await screen.findByText("Invalid equipment identifier."),
    ).toBeInTheDocument();
    expect(mocks.getEquipment).not.toHaveBeenCalled();
  });
});
