import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { amountInWordsINR, calcOrderTotals, dateTime, statusMeta, type Quote } from "@/lib/quotes";
import { BUSINESS_PHONE_DISPLAY } from "@/lib/whatsapp";

const PAGE_W = 595.28; // A4 width (pt)
const PAGE_H = 841.89; // A4 height (pt)
const MARGIN = 36;
const CONTENT_W = PAGE_W - MARGIN * 2;

const COL_INK = rgb(0.06, 0.09, 0.16);
const COL_MUTED = rgb(0.39, 0.45, 0.54);
const COL_LINE = rgb(0.82, 0.85, 0.89);
const COL_HEADER_BG = rgb(0.94, 0.96, 0.98);
const COL_BADGE_BG = rgb(0.06, 0.09, 0.16);
const COL_GREEN = rgb(0.02, 0.47, 0.34);

/**
 * Standard Helvetica only encodes WinAnsi characters (no U+20B9 rupee glyph or Devanagari).
 * Converts common symbols cleanly so PDF generation can never fail on user-entered text.
 */
function safePdfText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replaceAll("\u20B9", "Rs.")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replaceAll("\u2022", "*")
    .replaceAll("\u00D7", "x")
    .replaceAll("\u2212", "-")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function pdfMoney(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `Rs. ${safe.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = safePdfText(text);
  if (!clean) return [""];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Hard-split extraordinarily long single tokens (e.g. unbroken IDs/URLs)
      if (font.widthOfTextAtSize(word, size) > maxWidth) {
        let chunk = "";
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, size) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function billHeading(status: string): string {
  if (status === "accepted" || status === "dispatched") return "ORDER RECEIPT";
  if (status === "declined" || status === "cancelled") {
    return `${status.toUpperCase()} ORDER SUMMARY`;
  }
  return "ESTIMATE / BILL";
}

function drawRight(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color = COL_INK,
) {
  const clean = safePdfText(text);
  const w = font.widthOfTextAtSize(clean, size);
  page.drawText(clean, { x: rightX - w, y, size, font, color });
}

export async function generateBillPdfBytes(
  quote: Quote,
  contactEmail?: string,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`R.N. Chemicals Bill #${quote.id}`);
  doc.setAuthor("R.N. Chemicals");
  doc.setSubject(`Wholesale Order Bill #${quote.id}`);
  doc.setCreator("R.N. Chemicals Platform");

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const oblique = await doc.embedFont(StandardFonts.HelveticaOblique);

  const totals = calcOrderTotals(quote.quote_items);
  const statusLabel = safePdfText(statusMeta[quote.status]?.label ?? quote.status);
  const heading = billHeading(quote.status);

  // Column x-positions (total width = 523.28 pt)
  const colNum = MARGIN + 4;
  const colItem = MARGIN + 26;
  const colItemMaxW = 192;
  const colQtyR = MARGIN + 258;
  const colRateR = MARGIN + 322;
  const colTaxableR = MARGIN + 392;
  const colGstR = MARGIN + 452;
  const colAmountR = PAGE_W - MARGIN - 4;

  const pages: PDFPage[] = [];
  let page = doc.addPage([PAGE_W, PAGE_H]);
  pages.push(page);
  let y = PAGE_H - MARGIN;

  const drawTableHeader = () => {
    page.drawRectangle({
      x: MARGIN,
      y: y - 20,
      width: CONTENT_W,
      height: 20,
      color: COL_HEADER_BG,
    });
    page.drawLine({
      start: { x: MARGIN, y: y - 20 },
      end: { x: PAGE_W - MARGIN, y: y - 20 },
      thickness: 0.75,
      color: COL_LINE,
    });
    const hy = y - 13.5;
    page.drawText("#", { x: colNum, y: hy, size: 8, font: bold, color: COL_MUTED });
    page.drawText("ITEM DESCRIPTION", { x: colItem, y: hy, size: 8, font: bold, color: COL_MUTED });
    drawRight(page, "QTY", colQtyR, hy, bold, 8, COL_MUTED);
    drawRight(page, "RATE", colRateR, hy, bold, 8, COL_MUTED);
    drawRight(page, "TAXABLE", colTaxableR, hy, bold, 8, COL_MUTED);
    drawRight(page, "GST", colGstR, hy, bold, 8, COL_MUTED);
    drawRight(page, "AMOUNT", colAmountR, hy, bold, 8, COL_MUTED);
    y -= 24;
  };

  const newPageWithHeader = (includeTableHeader: boolean) => {
    page = doc.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    y = PAGE_H - MARGIN;
    page.drawText(safePdfText(`R.N. Chemicals - Bill #${quote.id} (cont.)`), {
      x: MARGIN,
      y: y - 10,
      size: 9,
      font: bold,
      color: COL_MUTED,
    });
    y -= 22;
    if (includeTableHeader) drawTableHeader();
  };

  // --- Brand Header ---
  page.drawText("R.N. Chemicals", {
    x: MARGIN,
    y: y - 20,
    size: 20,
    font: bold,
    color: COL_INK,
  });
  page.drawText("R.N. Enterprises * Housekeeping & Chemical Supplies", {
    x: MARGIN,
    y: y - 34,
    size: 9,
    font,
    color: COL_MUTED,
  });
  const contactLine = safePdfText(
    `Jaipur, Rajasthan * Ph: +91 ${BUSINESS_PHONE_DISPLAY}${contactEmail ? ` * ${contactEmail}` : ""}`,
  );
  page.drawText(contactLine, {
    x: MARGIN,
    y: y - 46,
    size: 8.5,
    font,
    color: COL_MUTED,
  });

  // Right badge
  const badgeW = bold.widthOfTextAtSize(heading, 8.5) + 18;
  page.drawRectangle({
    x: PAGE_W - MARGIN - badgeW,
    y: y - 20,
    width: badgeW,
    height: 18,
    color: COL_BADGE_BG,
  });
  page.drawText(heading, {
    x: PAGE_W - MARGIN - badgeW + 9,
    y: y - 14,
    size: 8.5,
    font: bold,
    color: rgb(1, 1, 1),
  });
  drawRight(page, `Order #${quote.id}`, PAGE_W - MARGIN, y - 33, bold, 10, COL_INK);
  drawRight(page, `Date: ${dateTime(quote.created_at)}`, PAGE_W - MARGIN, y - 45, font, 8.5, COL_MUTED);
  drawRight(page, `Status: ${statusLabel}`, PAGE_W - MARGIN, y - 56, bold, 8.5, COL_INK);

  y -= 66;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE_W - MARGIN, y },
    thickness: 1.5,
    color: COL_INK,
  });
  y -= 16;

  // --- Bill To / Note Section ---
  const leftW = CONTENT_W * 0.56;
  const noteX = MARGIN + leftW + 18;
  const noteW = CONTENT_W - leftW - 18;

  page.drawText("BILL / DELIVER TO", {
    x: MARGIN,
    y: y - 8,
    size: 7.5,
    font: bold,
    color: COL_MUTED,
  });
  let leftY = y - 21;
  for (const line of wrapText(quote.business_name || "Customer", bold, 10, leftW)) {
    page.drawText(line, { x: MARGIN, y: leftY, size: 10, font: bold, color: COL_INK });
    leftY -= 13;
  }
  for (const line of wrapText(quote.delivery_address, font, 9, leftW)) {
    page.drawText(line, { x: MARGIN, y: leftY, size: 9, font, color: COL_INK });
    leftY -= 12;
  }
  page.drawText(safePdfText(`Ph: ${quote.phone}`), {
    x: MARGIN,
    y: leftY,
    size: 9,
    font,
    color: COL_INK,
  });
  leftY -= 12;

  let rightY = y - 8;
  if (quote.customer_note) {
    page.drawText("CUSTOMER NOTE", {
      x: noteX,
      y: rightY,
      size: 7.5,
      font: bold,
      color: COL_MUTED,
    });
    rightY -= 13;
    for (const line of wrapText(quote.customer_note, oblique, 8.5, noteW)) {
      page.drawText(line, { x: noteX, y: rightY, size: 8.5, font: oblique, color: COL_INK });
      rightY -= 11.5;
    }
  }

  y = Math.min(leftY, rightY) - 8;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: PAGE_W - MARGIN, y },
    thickness: 0.75,
    color: COL_LINE,
  });
  y -= 10;

  // --- Item Table ---
  drawTableHeader();

  totals.lines.forEach((l, idx) => {
    const nameLines = wrapText(l.item.name_en, bold, 8.8, colItemMaxW);
    const metaText = safePdfText(
      `Unit: ${l.item.uom} * GST ${l.gstPercent}%${
        l.item.requested_rate !== null &&
        Math.abs(Number(l.item.requested_rate) - l.unitRate) > 0.001
          ? ` * Asked: ${pdfMoney(Number(l.item.requested_rate))}`
          : ""
      }`,
    );
    const metaLines = wrapText(metaText, oblique, 7.5, colItemMaxW);
    const rowH = Math.max(24, nameLines.length * 10.5 + metaLines.length * 9 + 8);

    if (y - rowH < MARGIN + 48) {
      newPageWithHeader(true);
    }

    const rowTop = y;
    page.drawText(String(idx + 1), {
      x: colNum,
      y: rowTop - 10,
      size: 8.5,
      font,
      color: COL_MUTED,
    });

    let ty = rowTop - 10;
    for (const nl of nameLines) {
      page.drawText(nl, { x: colItem, y: ty, size: 8.8, font: bold, color: COL_INK });
      ty -= 10.5;
    }
    for (const ml of metaLines) {
      page.drawText(ml, { x: colItem, y: ty, size: 7.5, font: oblique, color: COL_MUTED });
      ty -= 9;
    }

    drawRight(page, String(l.qty), colQtyR, rowTop - 10, font, 8.5, COL_INK);
    drawRight(page, pdfMoney(l.unitRate), colRateR, rowTop - 10, font, 8.5, COL_INK);
    drawRight(page, pdfMoney(l.taxable), colTaxableR, rowTop - 10, font, 8.5, COL_INK);
    drawRight(page, pdfMoney(l.gst), colGstR, rowTop - 10, font, 8.5, COL_INK);
    drawRight(page, pdfMoney(l.lineTotal), colAmountR, rowTop - 10, bold, 8.8, COL_INK);

    y -= rowH;
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE_W - MARGIN, y },
      thickness: 0.4,
      color: COL_LINE,
    });
  });

  // --- Totals & Signature Block ---
  const summaryBlockH = 165;
  if (y - summaryBlockH < MARGIN + 24) {
    newPageWithHeader(false);
  }

  y -= 14;
  const wordsBoxW = CONTENT_W * 0.56;
  const totalsLabelX = MARGIN + wordsBoxW + 24;

  // Left: Amount in words + notes
  page.drawText("AMOUNT IN WORDS", {
    x: MARGIN,
    y: y - 8,
    size: 7.5,
    font: bold,
    color: COL_MUTED,
  });
  let wy = y - 21;
  for (const line of wrapText(amountInWordsINR(totals.grandTotal), bold, 9.2, wordsBoxW)) {
    page.drawText(line, { x: MARGIN, y: wy, size: 9.2, font: bold, color: COL_INK });
    wy -= 12;
  }
  if (totals.savings > 0.01) {
    page.drawText(safePdfText(`Negotiated discount vs list price: ${pdfMoney(totals.savings)}`), {
      x: MARGIN,
      y: wy - 4,
      size: 8.5,
      font: bold,
      color: COL_GREEN,
    });
    wy -= 14;
  }
  const disclaimer =
    quote.status === "accepted" || quote.status === "dispatched"
      ? "Computer-generated order receipt from R.N. Chemicals. Intra-state GST split shown as CGST / SGST."
      : "Computer-generated estimate / quote request from R.N. Chemicals. Rates subject to confirmation. Intra-state GST split shown as CGST / SGST.";
  let dy = wy - 10;
  for (const line of wrapText(disclaimer, oblique, 7.6, wordsBoxW)) {
    page.drawText(line, { x: MARGIN, y: dy, size: 7.6, font: oblique, color: COL_MUTED });
    dy -= 10;
  }

  // Right: Totals breakdown
  let sy = y - 10;
  const totalRows: Array<[string, string, boolean]> = [
    ["Taxable Subtotal", pdfMoney(totals.subtotal), false],
    ["CGST (50%)", pdfMoney(totals.cgst), false],
    ["SGST (50%)", pdfMoney(totals.sgst), false],
    ["Total GST", pdfMoney(totals.gstTotal), false],
  ];
  for (const [label, val, isBold] of totalRows) {
    page.drawText(label, {
      x: totalsLabelX,
      y: sy,
      size: 8.8,
      font: isBold ? bold : font,
      color: COL_MUTED,
    });
    drawRight(page, val, PAGE_W - MARGIN, sy, isBold ? bold : font, 8.8, COL_INK);
    sy -= 14;
  }
  page.drawLine({
    start: { x: totalsLabelX, y: sy + 6 },
    end: { x: PAGE_W - MARGIN, y: sy + 6 },
    thickness: 1.4,
    color: COL_INK,
  });
  sy -= 8;
  page.drawText("Grand Total", {
    x: totalsLabelX,
    y: sy,
    size: 11,
    font: bold,
    color: COL_INK,
  });
  drawRight(page, pdfMoney(totals.grandTotal), PAGE_W - MARGIN, sy, bold, 11, COL_INK);

  // Signature row
  const sigY = Math.min(dy, sy) - 34;
  page.drawLine({
    start: { x: MARGIN, y: sigY + 18 },
    end: { x: PAGE_W - MARGIN, y: sigY + 18 },
    thickness: 0.6,
    color: COL_LINE,
  });
  page.drawText("Thank you for your business!", {
    x: MARGIN,
    y: sigY - 8,
    size: 8.5,
    font: oblique,
    color: COL_MUTED,
  });
  page.drawLine({
    start: { x: PAGE_W - MARGIN - 130, y: sigY + 1 },
    end: { x: PAGE_W - MARGIN, y: sigY + 1 },
    thickness: 0.7,
    color: COL_MUTED,
  });
  drawRight(page, "For R.N. Chemicals", PAGE_W - MARGIN, sigY - 10, bold, 8.5, COL_INK);

  // Page footer on all pages
  const totalPages = pages.length;
  pages.forEach((p, i) => {
    drawRight(
      p,
      `Page ${i + 1} of ${totalPages}`,
      PAGE_W - MARGIN,
      MARGIN - 16,
      font,
      7.5,
      COL_MUTED,
    );
    p.drawText(safePdfText(`R.N. Chemicals * Jaipur * +91 ${BUSINESS_PHONE_DISPLAY}`), {
      x: MARGIN,
      y: MARGIN - 16,
      size: 7.5,
      font,
      color: COL_MUTED,
    });
  });

  return await doc.save();
}
