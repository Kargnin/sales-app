import { moneySchema } from "@sales-app/shared";

export function formatCurrency(amount: string): string {
  return `₹${moneySchema.parse(amount)}`;
}
