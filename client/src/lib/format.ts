import { moneySchema } from "@sales-app/shared";

export function formatCurrency(amount: string): string {
  return `₹${moneySchema.parse(amount)}`;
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
