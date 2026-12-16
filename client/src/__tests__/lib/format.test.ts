import { formatCurrency } from "../../lib/format";

describe("formatCurrency", () => {
  it("preserves paise even when the rupee total exceeds integer precision", () => {
    expect(formatCurrency("9007199254740993.01")).toBe("₹9007199254740993.01");
    expect(formatCurrency("0.00")).toBe("₹0.00");
  });

  it.each(["", "bad", "12.3", "125.003"])(
    "rejects invalid server amounts (%s)",
    (input) => {
      expect(() => formatCurrency(input)).toThrow();
    },
  );
});
