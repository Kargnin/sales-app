import { moneySchema } from "@sales-app/shared";

export function formatCurrency(amount: string): string {
  // Keep the decimal string intact. Group the last three rupees, then pairs.
  return (
    "₹" + moneySchema.parse(amount).replace(/\B(?=(?:\d{2})*\d{3}\.)/g, ",")
  );
}

const timestamp = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
export const formatTimestamp = (iso: string) => timestamp.format(new Date(iso));
