import QRCode from 'qrcode';
import type { DatabaseSync } from 'node:sqlite';

/** Render text (e.g. a student card code) as a QR code data URL. Client-safe. */
export async function qrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, { width: 256, margin: 1 });
}

/**
 * Next student card code: `ACAD-` + zero-padded 5-digit sequence,
 * one higher than the highest existing card_code.
 */
export function nextCardCode(db: DatabaseSync): string {
  const row = db
    .prepare(
      `SELECT card_code FROM students
       WHERE card_code LIKE 'ACAD-%'
       ORDER BY card_code DESC LIMIT 1`
    )
    .get() as { card_code: string } | undefined;
  let n = 0;
  if (row?.card_code) {
    const m = /ACAD-(\d+)/.exec(row.card_code);
    if (m) n = parseInt(m[1], 10) || 0;
  }
  return `ACAD-${String(n + 1).padStart(5, '0')}`;
}
