import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Equipment from "../../app/routes/admin/equipment.jsx";

const mocks = vi.hoisted(() => ({
  listCategories: vi.fn(),
  listEquipment: vi.fn(),
  createEquipment: vi.fn(),
  patchEquipment: vi.fn(),
  archiveEquipment: vi.fn(),
}));

vi.mock("../../app/lib/catalogue-client.js", () => mocks);

const categories = [
  {
    id: 1,
    parentId: null,
    name: "Excavators",
    slug: "excavators",
    displayOrder: 0,
    archivedAt: null,
  },
];

const equipmentRow = {
  id: 7,
  categoryId: 1,
  name: "Excavator",
  slug: "excavator",
  description: null,
  trackingMode: "individual",
  pricingMode: "inquiry_only",
  featuredOrder: null,
  archivedAt: null,
};

const ok = (data, status = 200) => ({ ok: true, status, data, error: null });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.listCategories.mockResolvedValue(ok({ items: categories }));
  mocks.listEquipment.mockResolvedValue(
    ok({ items: [equipmentRow], page: 1, pageSize: 20, total: 1 }),
  );
  mocks.createEquipment.mockResolvedValue(ok({ ...equipmentRow, id: 8 }, 201));
  mocks.patchEquipment.mockResolvedValue(
    ok({ ...equipmentRow, name: "Excavator Pro" }),
  );
  mocks.archiveEquipment.mockResolvedValue(
    ok({ ...equipmentRow, archivedAt: "2026-12-27T10:00:00.000Z" }),
  );
});

function renderEquipment() {
  const Stub = createRoutesStub([
    { path: "admin/equipment", Component: Equipment },
  ]);
  return render(<Stub initialEntries={["/admin/equipment"]} />);
}

describe("admin equipment screen", () => {
  it("loads equipment, links to pricing and creates inquiry-only listings", async () => {
    const user = userEvent.setup();
    renderEquipment();

    expect(await screen.findByText("Excavator")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pricing" })).toHaveAttribute(
      "href",
      "/admin/equipment/7/pricing",
    );

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Category" }),
      "1",
    );
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Generator");
    await user.click(screen.getByRole("button", { name: "Create equipment" }));

    await waitFor(() =>
      expect(mocks.createEquipment).toHaveBeenCalledWith({
        categoryId: 1,
        name: "Generator",
        trackingMode: "individual",
        pricingMode: "inquiry_only",
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Equipment created.");
  });

  it("validates and submits exact rates when creating rates-mode equipment", async () => {
    const user = userEvent.setup();
    renderEquipment();
    expect(await screen.findByText("Excavator")).toBeInTheDocument();

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Category" }),
      "1",
    );
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Crane");
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Pricing mode" }),
      "rates",
    );
    await user.click(screen.getByRole("button", { name: "Create equipment" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Add at least one active rate.",
    );

    await user.click(screen.getByRole("button", { name: "Add rate" }));
    await user.type(screen.getByLabelText("Rate 1 amount"), "1500.00");
    await user.click(screen.getByRole("button", { name: "Create equipment" }));

    await waitFor(() =>
      expect(mocks.createEquipment).toHaveBeenCalledWith({
        categoryId: 1,
        name: "Crane",
        trackingMode: "individual",
        pricingMode: "rates",
        rates: [{ period: "hourly", amount: "1500.00" }],
      }),
    );
  });

  it("edits and archives existing equipment", async () => {
    const user = userEvent.setup();
    renderEquipment();
    expect(await screen.findByText("Excavator")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit" }));
    const nameInput = screen.getByRole("textbox", { name: "Name" });
    await user.clear(nameInput);
    await user.type(nameInput, "Excavator Pro");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(mocks.patchEquipment).toHaveBeenCalledWith(7, {
        name: "Excavator Pro",
      }),
    );

    await user.click(screen.getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(mocks.archiveEquipment).toHaveBeenCalledWith(7));
    expect(screen.getByRole("status")).toHaveTextContent("Archived Excavator.");
  });
});
