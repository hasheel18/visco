import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import RatesEditor from "../../app/components/admin/rates-editor.jsx";

describe("RatesEditor", () => {
  it("adds, edits and removes rate rows", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<RatesEditor rows={[]} onChange={onChange} />);
    expect(screen.getByText(/no active rates/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add rate" }));
    expect(onChange).toHaveBeenCalledWith([{ period: "hourly", amount: "" }]);

    rerender(
      <RatesEditor
        rows={[{ period: "hourly", amount: "" }]}
        onChange={onChange}
      />,
    );
    await user.type(screen.getByLabelText("Rate 1 amount"), "1500.00");
    expect(onChange).toHaveBeenCalledWith([{ period: "hourly", amount: "1" }]);

    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("renders validation errors", () => {
    render(
      <RatesEditor
        rows={[{ period: "daily", amount: "1500.00" }]}
        onChange={() => {}}
        error="Each rate period must be distinct."
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Each rate period must be distinct.",
    );
  });
});
