import * as XLSX from 'xlsx';
import { getDb } from '@/lib/db';
import { requireAuth, json, err } from '@/lib/auth';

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
const MAX_ROWS = 1000;

function toISODate(v: unknown): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const parsed = XLSX.SSF.parse_date_code(v);
    if (parsed) {
      const y = parsed.y;
      const m = String(parsed.m).padStart(2, '0');
      const d = String(parsed.d).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  if (typeof v === 'string') return v.trim();
  return '';
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return err('Invalid form data.', 400);
  }
  const file = form.get('file');
  if (!file || typeof file === 'string' || !(file instanceof File)) {
    return err('Please choose an Excel (.xlsx) or CSV file to import.', 400);
  }
  const name = (file.name || '').toLowerCase();
  if (!name.endsWith('.xlsx') && !name.endsWith('.xls') && !name.endsWith('.csv')) {
    return err('Only .xlsx or .csv files are supported.', 400);
  }
  const buf = Buffer.from(await file.arrayBuffer());
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buf, { type: 'buffer', cellDates: true });
  } catch {
    return err('Could not read this file. Please upload a valid Excel or CSV file.', 400);
  }
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) return err('The file has no data sheet.', 400);
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: true });
  if (rows.length === 0) return err('The file has no student rows.', 400);
  if (rows.length > MAX_ROWS) {
    return err(`The file has ${rows.length} rows. A maximum of ${MAX_ROWS} students can be imported at once.`, 400);
  }
  const firstRow = rows[0];
  if (!('Student Name' in firstRow) || !('Class' in firstRow)) {
    return err('The file must have "Student Name" and "Class" columns. Please use the sample file.', 400);
  }

  const db = getDb();
  const maxRow = db
    .prepare(`SELECT card_code FROM students WHERE card_code LIKE 'ACAD-%' ORDER BY card_code DESC LIMIT 1`)
    .get() as { card_code: string } | undefined;
  let nextNum = 1;
  if (maxRow?.card_code) {
    const n = parseInt(maxRow.card_code.replace('ACAD-', ''), 10);
    if (!Number.isNaN(n)) nextNum = n + 1;
  }

  let added = 0;
  let skipped = 0;
  const createdClasses: string[] = [];
  const errors: { row: number; reason: string }[] = [];
  const seen = new Set<string>();

  const insertStudent = db.prepare(
    `INSERT INTO students (name, father_name, parent_name, parent_phone, class_id, roll_no, admission_date, monthly_fee, address, card_code, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`
  );
  const findClass = db.prepare('SELECT * FROM classes WHERE name = ? AND section = ?');
  const createClass = db.prepare('INSERT INTO classes (name, section, monthly_fee) VALUES (?, ?, ?)');
  const findDuplicate = db.prepare(
    'SELECT id FROM students WHERE LOWER(name) = LOWER(?) AND class_id = ? AND roll_no = ?'
  );

  // Excel drops leading zeros on numeric cells ("01" becomes 1, a phone
  // number 03000000001 becomes 3000000001). Normalise both back.
  const normalizeRoll = (s: string) => (/^\d+$/.test(s) ? s.padStart(2, '0') : s);
  const normalizePhone = (s: string) => {
    const digits = s.replace(/\D/g, '');
    if (/^3\d{9}$/.test(digits)) return '0' + digits; // Pakistani mobile lost its leading 0
    return s;
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const sheetRow = i + 2; // header is row 1
    const val = (key: string) => {
      const v = row[key];
      return v === undefined || v === null ? '' : String(v).trim();
    };
    const studentName = val('Student Name');
    if (!studentName) {
      skipped++;
      errors.push({ row: sheetRow, reason: 'Student name is missing.' });
      continue;
    }
    const className = val('Class');
    if (!className) {
      skipped++;
      errors.push({ row: sheetRow, reason: 'Class is missing.' });
      continue;
    }
    const section = val('Section') || 'A';
    const rollNo = normalizeRoll(val('Roll No'));
    const parentPhone = normalizePhone(val('Parent Phone'));
    const rowFee = Number(String(row['Monthly Fee'] ?? '').trim()) || 0;

    let cls = findClass.get(className, section) as
      | { id: number; monthly_fee: number }
      | undefined;
    if (!cls) {
      const info = createClass.run(className, section, rowFee);
      cls = { id: Number(info.lastInsertRowid), monthly_fee: rowFee };
      createdClasses.push(`${className} - ${section}`);
    }
    const monthlyFee = rowFee > 0 ? rowFee : cls.monthly_fee || 0;

    const dupKey = `${studentName.toLowerCase()}|${cls.id}|${rollNo.toLowerCase()}`;
    const isDuplicate =
      seen.has(dupKey) || !!findDuplicate.get(studentName, cls.id, rollNo);
    if (isDuplicate) {
      skipped++;
      errors.push({ row: sheetRow, reason: 'Duplicate student (same name, class and roll number).' });
      continue;
    }
    seen.add(dupKey);
    const cardCode = `ACAD-${String(nextNum).padStart(5, '0')}`;
    nextNum++;
    insertStudent.run(
      studentName,
      val('Father Name'),
      val('Parent Name'),
      parentPhone,
      cls.id,
      rollNo,
      toISODate(row['Admission Date']),
      monthlyFee,
      val('Address'),
      cardCode
    );
    added++;
  }

  return json({ ok: true, added, skipped, createdClasses, errors });
}

