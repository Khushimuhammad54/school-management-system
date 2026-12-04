import * as XLSX from 'xlsx';
import { requireAuth } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEADERS = [
  'Student Name',
  'Father Name',
  'Parent Name',
  'Parent Phone',
  'Class',
  'Section',
  'Roll No',
  'Admission Date',
  'Monthly Fee',
  'Address',
];

const EXAMPLE_ROWS = [
  ['Ahmed Ali', 'Muhammad Ali', 'Ayesha Ali', '03001234567', 'Class 9', 'A', '03', '2026-12-01', 3000, 'House 12, Street 5, Lahore'],
  ['Sara Khan', 'Ahmed Khan', 'Fatima Khan', '03007654321', 'Class 9', 'A', '04', '2026-12-01', 3000, 'House 8, Street 2, Lahore'],
];

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const ws = XLSX.utils.aoa_to_sheet([HEADERS, ...EXAMPLE_ROWS]);
  ws['!cols'] = HEADERS.map((h) => ({ wch: Math.max(h.length + 4, 16) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Students');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return new Response(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="student-import-sample.xlsx"',
      'Content-Length': String(buf.length),
    },
  });
}
