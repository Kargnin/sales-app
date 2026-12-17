import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { buffer } from 'node:stream/consumers';
import { create } from 'fontkit';
import PDFDocument from 'pdfkit';
import type { Order } from '@sales-app/shared';
import { CommandError } from '../db/errors.js';

type Snapshot = Pick<
  Order,
  'id' | 'businessName' | 'shopName' | 'createdAt' | 'items' | 'totalAmount'
>;

// Render only the commercial facts at submission. Changing balances and
// operational information belong on the separate live Order Status Link.
export async function signingPdf(order: Snapshot) {
  const typeface = createRequire(import.meta.url).resolve(
    '@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf',
  );
  const font = create(readFileSync(typeface));
  function label(name: string) {
    const text = name.replace(/\s+/gu, ' ');
    if (
      !('hasGlyphForCodePoint' in font) ||
      [...text].some((char) => !font.hasGlyphForCodePoint(char.codePointAt(0)!))
    )
      throw new CommandError(
        422,
        'A name cannot be printed in this signing document',
      );
    return text;
  }
  const business = label(order.businessName);
  const shop = label(order.shopName);
  const products = order.items.map((item) => label(item.productNameSnapshot));
  const submitted = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Asia/Kolkata',
    hourCycle: 'h23',
  }).format(new Date(order.createdAt));

  const pdf = new PDFDocument({ size: 'A4', margin: 40, font: typeface });
  const bytes = buffer(pdf);
  const width = pdf.page.width - 80;
  const ink = '#1b252d';
  const muted = '#445465';
  let page = 0;
  const right = { align: 'right' as const };
  function heading() {
    if (page++) pdf.addPage();
    pdf.fillColor(ink).fontSize(21).text('Order Summary', 40, 35);
    pdf
      .fontSize(11)
      .fillColor(muted)
      .text('Not a tax invoice', 40, 45, { width, ...right });
    pdf.fontSize(10).text('Order ' + order.id, 40, 77);
    pdf.text('Page ' + page, 40, 77, { width, ...right });
    pdf.text('Submitted ' + submitted + ' IST', 40, 94);
    pdf
      .fillColor(ink)
      .fontSize(12)
      .text('Business   ' + business, 40, 122, { width });
    pdf.text('Shop   ' + shop, 40, pdf.y + 4, { width });
    const top = pdf.y + 25;
    pdf.rect(40, top - 7, width, 27).fill('#eef1f3');
    pdf.fillColor(muted).fontSize(10).text('Product', 46, top);
    pdf.text('Quantity', 240, top, { width: 65, ...right });
    pdf.text('Unit (INR)', 315, top, { width: 87, ...right });
    pdf.text('Subtotal (INR)', 410, top, { width: width - 376, ...right });
    pdf.fillColor(ink);
    return top + 31;
  }

  let y = heading();
  for (const [index, item] of order.items.entries()) {
    const name = products[index];
    const height = pdf.heightOfString(name, { width: 188 }) + 14;
    const last = index === order.items.length - 1;
    if (y + height > (last ? 570 : 766)) y = heading();
    pdf.text(name, 46, y, { width: 188 });
    pdf.text(String(item.quantity), 240, y, { width: 65, ...right });
    pdf.text(item.unitSellingPrice, 315, y, { width: 87, ...right });
    pdf.text(item.subtotal, 410, y, { width: width - 376, ...right });
    y += height;
    pdf
      .moveTo(40, y - 8)
      .lineTo(40 + width, y - 8)
      .stroke('#dde3e8');
  }
  pdf
    .fontSize(15)
    .text('Total   INR ' + order.totalAmount, 40, y + 9, { width, ...right });
  pdf
    .fontSize(11)
    .fillColor(muted)
    .text(
      'Your order was accepted when it was submitted. Signing is optional and does not change your cancellation window or payment status.',
      40,
      y + 50,
      { width },
    );
  pdf.fillColor(ink).text('Shop owner signature', 40, 668);

  // Documenso uses a 1-based page and percentages measured from the top left.
  const field = {
    identifier: 0,
    type: 'SIGNATURE',
    page,
    positionX: 7,
    positionY: 83,
    width: 40,
    height: 8,
  };
  pdf
    .rect(
      (pdf.page.width * field.positionX) / 100,
      (pdf.page.height * field.positionY) / 100,
      (pdf.page.width * field.width) / 100,
      (pdf.page.height * field.height) / 100,
    )
    .stroke('#80919e');
  pdf.end();
  return { bytes: await bytes, field };
}
