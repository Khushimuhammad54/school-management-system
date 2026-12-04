import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { seedIfEmpty } from './seed';

// Vercel serverless: only /tmp is writable, so the DB + uploads live there.
// Data on /tmp is per-instance and does not persist across cold starts —
// for real use, deploy on a VPS or set DATABASE_DIR to a hosted volume.
// Locally (and on a VPS) the data folder next to the project is used.
const DATA_DIR =
  process.env.DATABASE_DIR ||
  (process.env.VERCEL === '1'
    ? path.join('/tmp', 'school-ms-data')
    : path.join(process.cwd(), 'data'));
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'school.db');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

let _db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (_db) return _db;
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      academy_name TEXT DEFAULT 'My Academy',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      llm_api_key TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin','teacher','student','parent')),
      ref_id INTEGER,
      display_name TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS teachers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      subject TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      qualification TEXT DEFAULT '',
      salary INTEGER DEFAULT 0,
      join_date TEXT DEFAULT '',
      address TEXT DEFAULT '',
      status TEXT DEFAULT 'active'
    );
    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      section TEXT DEFAULT 'A',
      monthly_fee INTEGER DEFAULT 0,
      teacher_id INTEGER REFERENCES teachers(id)
    );
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      father_name TEXT DEFAULT '',
      parent_name TEXT DEFAULT '',
      parent_phone TEXT DEFAULT '',
      class_id INTEGER REFERENCES classes(id),
      roll_no TEXT DEFAULT '',
      admission_date TEXT DEFAULT '',
      monthly_fee INTEGER DEFAULT 0,
      address TEXT DEFAULT '',
      photo_path TEXT DEFAULT '',
      card_code TEXT UNIQUE,
      status TEXT DEFAULT 'active'
    );
    CREATE TABLE IF NOT EXISTS timetable (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      period INTEGER NOT NULL,
      start_time TEXT DEFAULT '',
      end_time TEXT DEFAULT '',
      subject TEXT DEFAULT '',
      teacher_id INTEGER REFERENCES teachers(id)
    );
    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id),
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('present','absent','leave','late')),
      method TEXT DEFAULT 'manual',
      snapshot_path TEXT DEFAULT '',
      marked_by INTEGER,
      UNIQUE (student_id, date)
    );
    CREATE TABLE IF NOT EXISTS fees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      amount INTEGER NOT NULL,
      paid_amount INTEGER DEFAULT 0,
      status TEXT DEFAULT 'unpaid',
      paid_date TEXT DEFAULT '',
      UNIQUE (student_id, month)
    );
    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      class_id INTEGER REFERENCES classes(id),
      subject TEXT DEFAULT '',
      exam_type TEXT DEFAULT 'test',
      exam_date TEXT DEFAULT '',
      total_marks INTEGER DEFAULT 100
    );
    CREATE TABLE IF NOT EXISTS results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      obtained_marks REAL NOT NULL,
      remarks TEXT DEFAULT '',
      UNIQUE (exam_id, student_id)
    );
    CREATE TABLE IF NOT EXISTS leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      leave_type TEXT DEFAULT 'sick',
      reason TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      reviewer_note TEXT DEFAULT '',
      reviewed_by INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS teacher_leaves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      leave_type TEXT DEFAULT 'personal',
      reason TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      reviewer_note TEXT DEFAULT '',
      reviewed_by INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_type TEXT NOT NULL CHECK (owner_type IN ('student','teacher','admin')),
      owner_id INTEGER NOT NULL,
      doc_type TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime TEXT DEFAULT '',
      size INTEGER DEFAULT 0,
      path TEXT NOT NULL,
      uploaded_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sms_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      absent_alert INTEGER DEFAULT 1,
      fee_reminder INTEGER DEFAULT 1,
      result_alert INTEGER DEFAULT 1,
      online_class_alert INTEGER DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS sms_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_name TEXT DEFAULT '',
      recipient_phone TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT DEFAULT 'general',
      status TEXT DEFAULT 'queued',
      related_id INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS online_classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      class_id INTEGER REFERENCES classes(id),
      subject TEXT DEFAULT '',
      class_date TEXT NOT NULL,
      class_time TEXT DEFAULT '',
      meet_link TEXT DEFAULT '',
      type TEXT DEFAULT 'live',
      video_url TEXT DEFAULT '',
      video_path TEXT DEFAULT '',
      status TEXT DEFAULT 'scheduled',
      created_by INTEGER,
      started_by INTEGER,
      started_at TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS group_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      message TEXT NOT NULL,
      sent_by INTEGER,
      recipients_count INTEGER DEFAULT 0,
      sms_queued INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS parent_children (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      UNIQUE (parent_user_id, student_id)
    );
    INSERT OR IGNORE INTO settings (id, academy_name) VALUES (1, 'My Academy');
    INSERT OR IGNORE INTO sms_settings (id) VALUES (1);
  `);
  _db = db;
  seedIfEmpty(db);
  return db;
}
