import { formatCurrency } from "../../lib/format";

describe("formatCurrency", () => {
  it.each([
    ["0.00", "₹0.00"],
    ["999.01", "₹999.01"],
    ["1000.00", "₹1,000.00"],
    ["12345.67", "₹12,345.67"],
    ["236400.15", "₹2,36,400.15"],
    ["9007199254740993.01", "₹9,00,71,99,25,47,40,993.01"],
  ])(
    "groups INR without rounding the rupees or paise in %s",
    (input, output) => {
      expect(formatCurrency(input)).toBe(output);
    },
  );

  it.each(["", "bad", "12.3", "125.003"])(
    "rejects invalid server amounts (%s)",
    (input) => {
      expect(() => formatCurrency(input)).toThrow();
    },
  );
});
