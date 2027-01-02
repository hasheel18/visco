import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Categories from "../../app/routes/admin/categories.jsx";

const mocks = vi.hoisted(() => ({
  listCategories: vi.fn(),
  createCategory: vi.fn(),
  patchCategory: vi.fn(),
  reorderCategories: vi.fn(),
  archiveCategory: vi.fn(),
}));

vi.mock("../../app/lib/catalogue-client.js", () => mocks);

const categories = [
  {
    id: 1,
    parentId: null,
    name: "Excavators",
    slug: "excavators",
    description: null,
    displayOrder: 0,
    archivedAt: null,
  },
  {
    id: 2,
    parentId: null,
    name: "Lighting",
    slug: "lighting",
    description: null,
    displayOrder: 1,
    archivedAt: null,
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.listCategories.mockResolvedValue({
    ok: true,
    status: 200,
    data: { items: categories },
    error: null,
  });
  mocks.createCategory.mockResolvedValue({
    ok: true,
    status: 201,
    data: { ...categories[0], id: 3 },
    error: null,
  });
  mocks.reorderCategories.mockResolvedValue({
    ok: true,
    status: 200,
    data: { items: [] },
    error: null,
  });
  mocks.archiveCategory.mockResolvedValue({
    ok: false,
    status: 409,
    data: {
      error: {
        code: "CATEGORY_HAS_ACTIVE_CHILDREN",
        message: "Category has active children.",
      },
    },
    error: "Category has active children.",
  });
});

describe("admin categories screen", () => {
  it("loads categories and validates before creating", async () => {
    const user = userEvent.setup();
    render(<Categories />);

    expect(await screen.findByText("Top-level categories")).toBeInTheDocument();
    expect(screen.getAllByText("Excavators").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Lighting").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Create category" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Category name must be 1–150 characters.",
    );
    expect(mocks.createCategory).not.toHaveBeenCalled();

    await user.type(
      screen.getByRole("textbox", { name: "Name" }),
      "Compactors",
    );
    await user.click(screen.getByRole("button", { name: "Create category" }));

    await waitFor(() =>
      expect(mocks.createCategory).toHaveBeenCalledWith({ name: "Compactors" }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Category created.");
  });

  it("reorders top-level categories and surfaces archive errors", async () => {
    const user = userEvent.setup();
    render(<Categories />);
    expect(await screen.findByText("Top-level categories")).toBeInTheDocument();

    const moveDown = screen.getAllByRole("button", { name: "Move down" })[0];
    await user.click(moveDown);
    await waitFor(() =>
      expect(mocks.reorderCategories).toHaveBeenCalledWith({
        parentId: null,
        orderedIds: [2, 1],
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Category order updated.",
    );

    await user.click(screen.getAllByRole("button", { name: "Archive" })[0]);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Category has active children.",
      ),
    );
  });
});
