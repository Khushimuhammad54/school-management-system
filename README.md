# School Management System

A complete, self-hosted school / academy management web app: students, teachers,
classes, timetable, fees with printable challans, attendance (manual, photo
check-in and card scan), exams, results, report cards, leave management,
documents, SMS alerts (sent from your own phone — no gateway, no internet
needed), online classes, class groups and an AI assistant.

Built with **Next.js 15 (App Router) + TypeScript + SQLite** (`node:sqlite`),
`bcryptjs` for password hashing and cookie sessions. All UI text is in
professional English.

## Quick start (local)

```bash
npm install          # also generates the PWA icons in public/icons/
npm run dev        # open http://localhost:3000
```

On first start the database is created at `data/school.db` and seeded with
sample data (see below). To re-run the seed check manually:

```bash
npm run seed
```

Production build:

```bash
npm run build
npm start
```

## First run — Administrator setup

There is **no default admin password**. On first open you will see a
one-time setup screen: create the Administrator username and password
(minimum 6 characters). After that, log in and use **Admin → Logins** to
create logins for teachers and students/parents.

## Demo logins (sample data — change or delete them)

| Role | Username | Password |
| --- | --- | --- |
| Teacher | `ahmed.raza` | `teacher123` |
| Student | `ali.khan.01` | `student123` |
| Student | `fatima.noor.02` | `student123` |
| Parent | `parent.demo` | `parent123` |

Sample data: teacher **Ahmed Raza** (Mathematics, Class 9-A), students
**Ali Khan** (Roll 01) and **Fatima Noor** (Roll 02), Class 9-A, monthly fee
Rs 3,000. Parent phone numbers in the seed are clearly-sample numbers
(`03000000001`, `03000000002`) — replace them with real numbers.

> Delete `data/school.db` to reset everything and re-seed from scratch.

## Features

- **Roles & login** — Administrator, Teacher, Student / Parent Panel, Parent.
  A student login sees only the Student / Parent Panel; a teacher sees only
  their own classes (Class Teacher + Lecture classes from the timetable).
  Passwords are hashed, sessions are stored in the database, logout and
  change-password are included.
- **Students** — CRUD, bulk import from Excel/CSV (sample template, preview,
  per-row errors, classes auto-created, duplicates skipped), documents
  (B-Form/CNIC, birth certificate, admission form, previous certificate,
  photo) with present/missing checklist, printable ID card with QR code.
- **Teachers** — CRUD, documents (CNIC, CV, degrees, experience letter,
  photo), leave application (admin approves/rejects; rejection reason is
  mandatory and shown to the teacher).
- **Classes & timetable** — classes with class teacher, weekly timetable
  periods with teacher + subject. A teacher's Lecture classes are derived
  from the timetable.
- **Fees** — monthly challans, full/partial payments, fee status, challan PDF
  (3 copies per page: Bank / Academy / Student, with cut lines) and
  Print All Challans for the month.
- **Attendance** — manual marking per class/date, monthly summary, Photo
  Check-in (enrolled photo, camera capture, teacher confirms — this is
  teacher-verified photo check-in, **not** automatic face recognition) and
  Card Scan (QR/barcode ID card, camera or USB scanner or typed code).
- **Exams & results** — exams per subject, marks entry, automatic grade +
  percentage + performance comment bands (90%+ Outstanding, 80%+ Excellent,
  70%+ Good, 60%+ Satisfactory, 50%+ weak pass, below 50% Needs
  improvement). Report Card per student (all subjects, grand total, overall
  %/grade, a single overall Teacher's Comment, class position, attendance %)
  with Print/PDF.
- **Leave** — students and teachers apply with reason/dates/type;
  approve/reject with mandatory rejection reason shown to the applicant;
  approved leave auto-marks attendance as leave.
- **SMS Center** — message log/queue; auto SMS alerts (absent alert, fee
  reminder, result SMS, live-class link SMS) with ON/OFF toggles and
  duplicate prevention. Sending uses **your own phone**: each queued message
  has a "Send from Phone" link that opens your device Messages app
  pre-filled — the SMS goes over your SIM/mobile network, no internet and
  no SMS gateway needed. Mark Sent to confirm.
- **Class Groups** — one automatic group per class (all students via parent
  phones + class/lecture teachers); send one message to the whole group at
  once, with history.
- **Online Classes** — schedule live classes (Zoom/Meet link, class,
  subject, date, time) with status Scheduled / Live Now / Ended; **only the
  teacher** gets the Start Live Class button (students/parents see Join
  only while live). Recorded classes via YouTube/Google Drive link or video
  upload, playable in-page.
- **Parent Linking** — one parent login links multiple children (a child can
  link to both parents); the Parent Panel shows a summary card per child +
  total fees due, and a parent can apply for leave for any child.
- **AI Assistant** — floating chat in every panel, answering from your real
  data and scoped to the signed-in role; English and Roman Urdu answers.
  Set an OpenAI-compatible API key in Settings for LLM answers — without a
  key, built-in rule-based answers still work for common questions.

## Deployment notes

- **Local / VPS:** SQLite works out of the box. Run `npm run build` then
  `npm start` (or `pm2 start npm -- start`). Keep the `data/` folder
  persistent — it holds the database and uploaded files.
- **Vercel:** the filesystem is ephemeral and SQLite will not persist
  between deployments. For Vercel, use a hosted database (e.g. Turso,
  Postgres via Vercel Postgres, or any hosted SQLite-compatible service)
  and adapt `src/lib/db.ts` to that driver; the rest of the app is standard
  Next.js.
- **Security:** run behind HTTPS, keep the server private, and change all
  demo passwords immediately after setup. Uploaded files are served only to
  logged-in users.

## Project structure

```
app/                  Next.js App Router pages + API routes
  api/                JSON API (auth, students, fees, attendance, ...)
  login/ setup/       Auth screens
  dashboard/          Role-based panels
src/
  lib/                db (SQLite schema + seed), auth (sessions), utils
  components/         Admin / Teacher / Student panels, Assistant, shared UI
scripts/seed.ts       Seed check (also runs automatically on first start)
data/                 SQLite database + uploads (git-ignored, created on run)
```
