import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import LibsqlDatabase from 'libsql';
import { seedIfEmpty } from './seed';

// ---------------------------------------------------------------------------
// Database layer — two backends, one sync API
//
// Local (default, unchanged): node:sqlite file database. Data lives in
// ./data (or DATABASE_DIR, or /tmp on Vercel — see below).
//
// Hosted (when TURSO_DATABASE_URL is set): Turso via the native `libsql`
// package — the same sync engine @libsql/client uses for local/replica
// databases. Why the native package and not @libsql/client directly?
// @libsql/client's public API is async-only (execute() returns a Promise),
// while all 66 getDb() call sites in this codebase use the database
// synchronously (db.prepare(sql).get()/all()/run(), db.exec()). The native
// `libsql` Database exposes the identical better-sqlite3-compatible sync API
// and speaks to a remote Turso database with blocking HTTP calls, so no
// other file had to change. @libsql/client stays installed (its dependency)
// for future async use.
// ---------------------------------------------------------------------------

const DATA_DIR =
  process.env.DATABASE_DIR ||
  (process.env.VERCEL === '1'
    ? path.join('/tmp', 'school-ms-data')
    : path.join(process.cwd(), 'data'));
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'school.db');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const TURSO_URL = process.env.TURSO_DATABASE_URL;
const TURSO_TOKEN = process.env.TURSO_AUTH_TOKEN;

const SCHEMA_SQL = `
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
  `;

type LibsqlDb = InstanceType<typeof LibsqlDatabase>;

/** libsql rows carry a non-standard `_metadata` field — strip it so callers
 *  (and JSON responses) see plain row objects exactly like node:sqlite. */
function stripMetadata(row: unknown): unknown {
  if (row !== null && typeof row === 'object' && '_metadata' in (row as Record<string, unknown>)) {
    const { _metadata, ...rest } = row as Record<string, unknown>;
    return rest;
  }
  return row;
}

/**
 * Wrap a native libsql Database so it matches the DatabaseSync call shapes
 * used across the codebase: prepare(sql).get(...args) / .all(...args) /
 * .run(...args) -> { changes, lastInsertRowid: number }, and exec(sql).
 */
function wrapLibsql(db: LibsqlDb): DatabaseSync {
  const shim = {
    prepare(sql: string) {
      const stmt = db.prepare(sql);
      return {
        get(...params: unknown[]) {
          return stripMetadata(stmt.get(...params));
        },
        all(...params: unknown[]) {
          return (stmt.all(...params) as unknown[]).map(stripMetadata);
        },
        run(...params: unknown[]) {
          const res = stmt.run(...params);
          return { changes: res.changes, lastInsertRowid: Number(res.lastInsertRowid) };
        },
      };
    },
    exec(sql: string) {
      db.exec(sql);
    },
  };
  return shim as unknown as DatabaseSync;
}

/** Run the schema one statement at a time (safer over a remote connection
 *  than a single multi-statement batch). No PRAGMAs — Turso does not need
 *  journal_mode/foreign_keys settings. */
function execSchemaRemote(db: LibsqlDb): void {
  for (const part of SCHEMA_SQL.split(';')) {
    const stmt = part.trim();
    if (stmt) db.exec(stmt);
  }
}

/**
 * Open the Turso-backed database.
 * - `file:...` URL: plain local file through the same libsql engine
 *   (used for local testing without a remote database).
 * - `libsql://` / `https://` URL: remote Turso database, authenticated
 *   with TURSO_AUTH_TOKEN.
 */
function openTursoDb(): DatabaseSync {
  const url = TURSO_URL as string;
  let db: LibsqlDb;
  if (url.startsWith('file:')) {
    const filePath = url.replace(/^file:\/\//, '').replace(/^file:/, '');
    const resolved = path.isAbsolute(filePath)
      ? filePath
      : path.join(process.cwd(), filePath);
    const dir = path.dirname(resolved);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    db = new LibsqlDatabase(resolved);
  } else {
    if (!TURSO_TOKEN) {
      throw new Error(
        'TURSO_DATABASE_URL is set but TURSO_AUTH_TOKEN is missing. ' +
          'Set TURSO_AUTH_TOKEN to the Turso database auth token.'
      );
    }
    // The bundled libsql types omit the runtime-supported `authToken`
    // option (see libsql/index.js: databaseOpenWithSync / databaseOpen).
    db = new LibsqlDatabase(url, { authToken: TURSO_TOKEN } as never);
  }
  execSchemaRemote(db);
  return wrapLibsql(db);
}

let _db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (_db) return _db;
  if (TURSO_URL) {
    _db = openTursoDb();
  } else {
    const db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    db.exec(SCHEMA_SQL);
    _db = db;
  }
  seedIfEmpty(_db);
  return _db;
}
