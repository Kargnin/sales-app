import { useRef, useState } from "react";
import { printAsync } from "expo-print";
import type { OrderSummary } from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { formatCurrency } from "../../lib/format";
import { orderReference } from "./order-labels";
import { summaryDate, summaryStatus } from "./order-summary";

// All substitutions are text nodes. Never load external resources or include
// a status link, a signing link, or any part of the private detail screen.
function escapeText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function printDocument(order: OrderSummary) {
  const reference = orderReference(order.id);
  return `<!DOCTYPE html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Order Summary ${reference}</title>
<style>
  @page {
    margin: 15mm;
    @bottom-left { content: "Order ${reference} · ${order.disclaimer}"; font: 9pt sans-serif }
    @bottom-right { content: counter(page) " / " counter(pages); font: 9pt sans-serif }
  }
  body { margin: 0; color: #121212; font: 11pt/1.45 sans-serif;
    font-variant-numeric: tabular-nums; overflow-wrap: anywhere }
  header, section { display: flex; flex-wrap: wrap; align-items: baseline;
    justify-content: space-between; gap: 6pt 16pt; break-inside: avoid }
  header { padding-bottom: 10pt; border-bottom: 2pt solid }
  h1 { margin: 0; font: 24pt/1.25 Georgia, serif }
  section { margin-top: 12pt }
  small, th, dt { color: #474645; font-size: 10pt }
  table { width: 100%; margin-top: 22pt; border-collapse: collapse; text-align: right }
  tr { break-inside: avoid }
  td, th { padding: 8pt 0 8pt 10pt; border-bottom: 1pt solid #d1bba4; vertical-align: top }
  td:first-child, th:first-child { padding-left: 0; text-align: left; width: 45% }
  td:not(:first-child) { white-space: nowrap }
  footer { break-inside: avoid }
  footer section { border-bottom: 1pt solid; padding-bottom: 12pt; font-size: 15pt }
  dl { margin-top: 16pt }
  dl div { display: flex; justify-content: space-between; gap: 16pt; margin-bottom: 5pt }
  dd { margin: 0; text-align: right }
</style>
</head>
<body>
  <header><h1>Order Summary</h1><strong>${order.disclaimer}</strong></header>
  <section><strong>Order ${reference}</strong><span>Submitted ${summaryDate(order.createdAt)}</span></section>
  <section>
    <div><small>Business</small><br><strong>${escapeText(order.businessName)}</strong></div>
    <div><small>Shop</small><br><strong>${escapeText(order.shopName)}</strong></div>
  </section>
  <table>
    <thead><tr><th>Product</th><th>Qty</th><th>Unit price</th><th>Subtotal</th></tr></thead>
    <tbody>${order.items
      .map(
        (line) =>
          `<tr><td>${escapeText(line.productNameSnapshot)}</td><td>${line.quantity}</td>
        <td>${formatCurrency(line.unitSellingPrice)}</td><td>${formatCurrency(line.subtotal)}</td></tr>`,
      )
      .join("")}</tbody>
  </table>
  <footer>
    <section><strong>Order total</strong><strong>${formatCurrency(order.totalAmount)}</strong></section>
    <dl>${summaryStatus(order)
      .map(
        ([label, value]) =>
          `<div><dt>${label}</dt><dd>${escapeText(value)}</dd></div>`,
      )
      .join("")}</dl>
    <small>Last updated ${summaryDate(order.updatedAt)}</small>
  </footer>
</body>
</html>`;
}

export function PrintOrderSummary({
  order,
  disabled,
}: {
  order: OrderSummary;
  disabled: boolean;
}) {
  const web = process.env.EXPO_OS === "web";
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState(false);

  async function print() {
    setError(false);
    setPrinting(true);
    try {
      if (web) {
        // expo-print on web prints the entire Admin page. Print only this document.
        const page = frame.current?.contentWindow;
        if (!page) throw new Error();
        page.print();
      } else {
        await printAsync({ html: printDocument(order) });
      }
    } catch {
      setError(true);
    } finally {
      setPrinting(false);
    }
  }
  return (
    <>
      {web && (
        <iframe
          ref={frame}
          hidden
          title="Printable Order Summary"
          srcDoc={printDocument(order)}
          onLoad={() => setLoaded(true)}
        />
      )}
      <Button
        disabled={disabled || (web && !loaded)}
        loading={printing}
        onPress={print}
      >
        Print summary
      </Button>
      {error && (
        <Text role="alert">Printing was cancelled or unavailable.</Text>
      )}
    </>
  );
}
