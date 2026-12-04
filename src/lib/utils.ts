/** Shared helpers: grades, comments, formatting. All user-facing text is professional English. */

export function gradeFromPct(pct: number): string {
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B';
  if (pct >= 60) return 'C';
  if (pct >= 50) return 'D';
  return 'F';
}

/** Performance comment bands (professional English). */
export function commentFromPct(pct: number): string {
  if (pct >= 90) return 'Outstanding performance! Keep up the excellent work.';
  if (pct >= 80) return 'Excellent work! A little more effort can take you to the top.';
  if (pct >= 70) return 'Good performance. Keep revising regularly to improve further.';
  if (pct >= 60) return 'Satisfactory performance. More focus and practice are needed.';
  if (pct >= 50) return 'Passed, but performance is weak. Please work harder and seek help where needed.';
  return 'Needs improvement. Please study regularly and ask your teacher for guidance.';
}

export function pctOf(obtained: number, total: number): number {
  if (!total) return 0;
  return Math.round((obtained / total) * 1000) / 10;
}

export function formatPKR(n: number): string {
  return `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function monthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, (m || 1) - 1, 1);
  return d.toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

export function uid(prefix = ''): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function amountInWords(n: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  function belowThousand(x: number): string {
    let s = '';
    if (x >= 100) {
      s += ones[Math.floor(x / 100)] + ' Hundred';
      x %= 100;
      if (x) s += ' ';
    }
    if (x >= 20) {
      s += tens[Math.floor(x / 10)];
      if (x % 10) s += ' ' + ones[x % 10];
    } else if (x >= 10) {
      s += teens[x - 10];
    } else if (x > 0) {
      s += ones[x];
    }
    return s;
  }
  if (n === 0) return 'Zero Rupees Only';
  let out = '';
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;
  if (crore) out += belowThousand(crore) + ' Crore ';
  if (lakh) out += belowThousand(lakh) + ' Lakh ';
  if (thousand) out += belowThousand(thousand) + ' Thousand ';
  if (rest) out += belowThousand(rest);
  return (out.trim() + ' Rupees Only').replace(/\s+/g, ' ');
}
