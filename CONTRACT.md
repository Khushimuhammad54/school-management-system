# Build Contract — School Management System (standalone rebuild)

Read this first. It is the single source of truth for how the pieces fit
together. The scaffold already exists: `package.json`, `tsconfig.json`,
`next.config.ts`, `.gitignore`, `README.md`, `src/lib/db.ts`,
`src/lib/seed.ts`, `src/lib/auth.ts`, `src/lib/utils.ts`,
`app/layout.tsx`, `app/page.tsx`, `app/globals.css`,
`app/api/files/[...path]/route.ts`, `scripts/seed.ts`.

## Stack

Next.js 15 (App Router, Node runtime) + TypeScript + SQLite via
`node:sqlite` (`DatabaseSync`, synchronous) + `bcryptjs` + `xlsx` +
`jspdf` + `qrcode` + `jsqr`. Plain CSS only — use ONLY the classes in
`app/globals.css` (no inline style objects except width/positioning).
**All UI text in professional English. No Roman Urdu anywhere in the UI.**

## Database

`src/lib/db.ts` exports `getDb(): DatabaseSync` (auto-creates schema +
seeds on first use) and `UPLOAD_DIR` (data/uploads). Tables: `settings`,
`users`, `sessions`, `teachers`, `classes`, `students`, `timetable`,
`attendance`, `fees`, `exams`, `results`, `leaves`, `teacher_leaves`,
`documents`, `sms_settings`, `sms_logs`, `online_classes`,
`group_messages`, `parent_children`. Read the schema in `src/lib/db.ts`
before writing any query. Seed data (ids are stable): teacher id 1
Ahmed Raza (Mathematics), class id 1 "Class 9" section A (fee 3000,
teacher 1), students id 1 Ali Khan (roll 01, parent phone 03000000001,
card ACAD-00001) and id 2 Fatima Noor (roll 02, parent phone
03000000002, card ACAD-00002), fees 2026-12 unpaid 3000 each, exams
ids 1/2/3 = Monthly Test - December 2026 (Mathematics/English/Science,
total 100), results for Ali Khan: 85/78/92. Demo logins: teacher
`ahmed.raza`/`teacher123`, students `ali.khan.01`/`student123`,
`fatima.noor.02`/`student123`, parent `parent.demo`/`parent123` (linked
to both students). Admin is NOT seeded — first-run setup creates it.

## Auth (`src/lib/auth.ts`)

- `getSessionUser(req: Request): SessionUser | null` — route handlers.
- `requireAuth(req, roles?)` — returns `SessionUser` or an error Response.
- `createSession(userId)`, `destroySession(token)`,
  `sessionCookieHeader(token)`, `clearSessionCookieHeader()`,
  `hashPassword`, `verifyPassword`, `json(data, status)`, `err(msg, status)`.
- `SessionUser = { id, username, role, refId, displayName }`.
  Roles: `admin | teacher | student | parent`.
- Cookie name: `sms_session` (HttpOnly, 7 days).
- API response shape: `{ ok: true, ...data }` or `{ ok: false, error }`.

## Helpers (`src/lib/utils.ts`)

`gradeFromPct(pct)` (90+ A+, 80+ A, 70+ B, 60+ C, 50+ D, else F),
`commentFromPct(pct)` (professional English bands: 90+ Outstanding,
80+ Excellent, 70+ Good, 60+ Satisfactory, 50+ weak pass, below 50
Needs improvement), `pctOf`, `formatPKR`, `todayISO`, `monthKey`,
`monthLabel`, `amountInWords`, `uid`.

## API conventions

- Route handlers under `app/api/.../route.ts`, `export const runtime =
  'nodejs'; export const dynamic = 'force-dynamic';`.
- Every handler: `const auth = requireAuth(req, [...roles]); if (auth
  instanceof Response) return auth;`
- Use prepared statements. Never trust client-supplied ids without a
  server-side scope check (teacher: only their classes; student: only
  their own id; parent: only linked children via `parent_children`).
- File uploads: `req.formData()`, save under `UPLOAD_DIR` with a unique
  name, store the relative path in the DB; download via the existing
  `/api/files/[...path]` route (already built, auth-gated).

## File ownership (DO NOT write outside your own list)

- **Agent A (auth + shell + assistant):**
  `app/login/page.tsx`, `app/setup/page.tsx`, `app/dashboard/page.tsx`,
  `src/components/shared/DashboardShell.tsx`,
  `src/components/Assistant.tsx`, `app/api/auth/setup/route.ts`,
  `app/api/auth/login/route.ts`, `app/api/auth/logout/route.ts`,
  `app/api/auth/me/route.ts`, `app/api/auth/change-password/route.ts`,
  `app/api/assistant/route.ts`
- **Agent B1 (admin core data):**
  `app/api/students/route.ts`, `app/api/students/[id]/route.ts`,
  `app/api/teachers/route.ts`, `app/api/teachers/[id]/route.ts`,
  `app/api/classes/route.ts`, `app/api/classes/[id]/route.ts`,
  `app/api/timetable/route.ts`, `app/api/documents/route.ts`,
  `app/api/settings/route.ts`, `app/api/import/route.ts`,
  `app/api/import/sample/route.ts`,
  `src/components/admin/StudentsTab.tsx`,
  `src/components/admin/TeachersTab.tsx`,
  `src/components/admin/ClassesTab.tsx`,
  `src/components/admin/TimetableTab.tsx`,
  `src/components/admin/DocumentsTab.tsx`,
  `src/components/admin/SettingsTab.tsx`
- **Agent B2 (admin operations + PDFs + SMS + groups + online):**
  `src/lib/pdf.ts`, `app/api/fees/route.ts`,
  `app/api/fees/challan/route.ts`, `app/api/fees/challan-all/route.ts`,
  `app/api/attendance/route.ts`, `app/api/exams/route.ts`,
  `app/api/results/route.ts`, `app/api/report-card/route.ts`,
  `app/api/leaves/route.ts`, `app/api/admin/stats/route.ts`,
  `app/api/sms/route.ts`, `app/api/groups/route.ts`,
  `app/api/online-classes/route.ts`,
  `src/components/admin/AdminPanel.tsx`,
  `src/components/admin/FeesTab.tsx`,
  `src/components/admin/AttendanceTab.tsx`,
  `src/components/admin/ExamsTab.tsx`,
  `src/components/admin/LeavesTab.tsx`,
  `src/components/admin/SmsTab.tsx`,
  `src/components/admin/GroupsTab.tsx`,
  `src/components/admin/OnlineClassesTab.tsx`,
  `src/components/admin/ReportCardModal.tsx`
- **Agent C (teacher + student/parent panels + attendance extras):**
  `src/lib/qr.ts`, `app/api/teacher/route.ts`,
  `app/api/student/route.ts`, `app/api/parent/route.ts`,
  `app/api/attendance/scan/route.ts`,
  `app/api/attendance/photo/route.ts`,
  `src/components/teacher/TeacherPanel.tsx`,
  `src/components/teacher/PhotoCheckin.tsx`,
  `src/components/teacher/CardScan.tsx`,
  `src/components/student/StudentPanel.tsx`,
  `src/components/shared/IdCard.tsx`

## Component contracts

- Every panel/tab component receives exactly one prop: `{ user:
  SessionUser }`.
- `AdminPanel` (B2) renders the admin tabs and imports B1 tabs from
  `@/components/admin/StudentsTab` etc. Tab order: Dashboard, Students,
  Teachers, Classes, Timetable, Fees, Attendance, Exams, Leaves,
  Documents, SMS, Groups, Online Classes, Settings.
- `TeacherPanel` (C) tabs: Home, My Classes, Attendance, Exams & Marks,
  Leaves, Timetable, My Documents, Online Classes.
- `StudentPanel` (C) serves BOTH `student` and `parent` roles. Parent:
  children summary cards + total fees due, click a child for the full
  record, apply leave for any child. Student: own record only. Tabs:
  Home, Attendance, Fees, Results, Timetable, Leave, Documents,
  Online Classes.
- `DocumentsTab` (B1) props: `{ user, ownerType: 'student' |
  'teacher' | 'admin', ownerId: number, ownerName: string }`. Document
  type checklists — student: B-Form/CNIC, Birth Certificate, Admission
  Form, Previous School Certificate / Last Result Card, Passport Photo;
  teacher: CNIC, CV/Resume, Degree Certificate, Experience Letter,
  Passport Photo; admin: CNIC, Appointment/Ownership Document, Academy
  Registration Certificate, Passport Photo. Upload PDF/photo up to 8MB.
- `ReportCardModal` (B2) props: `{ user, studentId, onClose }`. It calls
  `GET /api/report-card?studentId=…&examId=…` (examId empty = all
  exams, default scope "Sab Exams (Complete Record)").
- `IdCard` (C, in `src/components/shared/IdCard.tsx`) props: `{ student:
  { id, name, className, rollNo, cardCode, photoPath } }`. Renders a
  printable ID card with QR code (from `qr.ts`) + photo and a
  "Download PNG" button (draw to canvas, download). B1's StudentsTab
  imports it.
- `Assistant` (A) is rendered by `DashboardShell` for every logged-in
  role (floating button + chat panel). It POSTs to `/api/assistant`
  with `{ question, history }`.

## Shared rules

- New student `card_code`: `ACAD-` + zero-padded 5-digit sequence
  (next number after the highest existing code).
- Auto SMS (B2, in the same handlers that save the data): absent alert
  on attendance save; fee reminder on challan generation; result SMS on
  marks save (marks, %, grade, comment); live-class link SMS on live
  class creation. Read toggles from `sms_settings` (all ON by default).
  Dedupe: never queue the same alert twice for the same student +
  type + related date/month/exam id. Bulk fee reminders endpoint
  queues reminders for all unpaid students of a month. Sending = the
  user’s own phone: each queued SMS gets a `sms:` link
  (`sms:<phone>?body=<encoded message>`) plus a Mark Sent button that
  sets status `sent`. No gateway, no external SMS API.
- Live classes: status `scheduled | live | ended` (past-date classes
  read as Ended). ONLY the teacher gets Start Live Class (sets status
  live, started_by/at); students/parents see Join only while live.
  Recorded classes: YouTube/Drive link or video upload (~45MB).
- Photo Check-in (C): enrol photo on the student profile (photo_path),
  camera capture via `getUserMedia`, side-by-side compare, TEACHER
  confirms, attendance row `method='photo'`, snapshot saved. UI must
  state plainly this is teacher-verified photo check-in, NOT automatic
  face recognition.
- Card Scan (C): `POST /api/attendance/scan { code, classId, date }`
  resolves `card_code` → student, upserts attendance `method='card'`,
  returns `{ ok, student, alreadyMarked }`. Camera decode with `jsqr`
  from a canvas frame; also accept typed code and USB scanner input
  (keyboard wedge = fast typing + Enter in the same input).
- Report Card (B2): `GET /api/report-card?studentId&examId` returns
  student, class, teacher, subjects (subject name ONLY — no exam
  title/date next to rows; header just "Subject"), each with
  obtained/total/pct/grade and NO per-subject comment; grand total,
  overall pct/grade, ONE overall "Teacher's Comment" from
  `commentFromPct(overallPct)`; class position (rank by total among
  class students with results in scope); attendance as % only; NO
  bottom attendance line. PDF (jspdf, A4) mirrors the screen exactly.
- Fee challan PDF (B2, `src/lib/pdf.ts`): 3 copies per page
  (Bank / Academy / Student) with dashed cut lines, academy
  name/address/phone, student, father name, class, roll no, month, fee
  amount, paid/balance, amount in words, coloured PAID/UNPAID status.
- Leave rules (B2): student leaves reviewed by admin OR the class
  teacher; teacher leaves reviewed by admin only. Rejection REQUIRES
  `reviewer_note` (server-enforced, 400 otherwise) and the note is
  shown to the applicant with the rejected status. Approved student
  leave auto-marks attendance `status='leave'` for every date in range.
- Parent linking (C): `POST /api/parent/link { parentUserId,
  studentId }` (admin only) and unlink. `GET /api/parent?childId=…`
  verifies the link server-side before returning any child record.
  SMS alerts always include the child's name and go to the single
  parent number.
- Login screen (A): exactly 3 portal buttons BELOW the form —
  Administrator, Teacher, Student / Parent Panel. NO Parent button.
  Professional English only, no extra explanatory text. First-run
  setup screen when no admin user exists.
- Never commit secrets. Never write `node_modules`, `.next`, or
  `data/` — they are git-ignored.

## Mobile + PWA + performance (required)

- **Responsive, mobile-first.** The sidebar becomes a fixed bottom
  navigation bar on phones (CSS already in `app/globals.css` — the
  `DashboardShell` sidebar markup must be plain nav buttons so it works
  in both modes; the sidebar title/role tag are hidden on mobile by CSS).
  Touch targets are at least 44px on small screens. Wrap every
  `<table>` in `<div className="table-wrap">` so tables scroll
  horizontally on phones instead of breaking the layout. Grids collapse
  to one column on small screens (CSS already handles this).
- **PWA (already scaffolded).** `public/manifest.json`,
  `public/icons/icon-192.png`, `public/icons/icon-512.png`,
  `public/sw.js` (offline app shell + stale-while-revalidate caching)
  and `src/components/shared/PwaRegister.tsx` (registers the service
  worker in production and shows an "Install App" button on
  `beforeinstallprompt`) are already wired into `app/layout.tsx`. Do not
  remove or break them.
- **Performance.** Code-split heavy screens: panels must load tab
  components with `next/dynamic` so the initial bundle stays small.
  Paginate every list: list endpoints accept `?page=&limit=` (default
  limit 25, max 100) and return `{ ok, rows, total, page, pages }`;
  list UIs show a pager and never fetch all rows at once. Avoid
  loading all data on first paint — fetch each tab's data when the tab
  opens.

## Verification (each agent)

After writing your files, run `npx tsc --noEmit` from the project root
and fix errors in YOUR files (other agents' files may not exist yet —
ignore "Cannot find module" errors for paths owned by other agents, but
report them). Do NOT run `npm run build` until integration (the parent
agent does that). Report: files created, key endpoints, and anything you
could not build.
