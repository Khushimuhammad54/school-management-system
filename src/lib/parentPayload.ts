import type { DatabaseSync } from 'node:sqlite';
import { STUDENT_DOC_CHECKLIST } from './studentPayload';

export interface ParentChildSummary {
  studentId: number;
  name: string;
  className: string;
  rollNo: string;
  photoPath: string;
  attendancePct: number;
  feeDue: number;
  pendingLeaves: number;
  missingDocs: string[];
}

export interface ParentPayload {
  parent: { id: number; username: string; displayName: string };
  children: ParentChildSummary[];
  totalFeesDue: number;
}

/**
 * Parent portal overview — the same shape returned by GET /api/parent
 * (without childId). Shared by /api/parent and the admin view-as endpoint
 * so the admin sees exactly what the parent sees.
 */
export function buildParentPayload(db: DatabaseSync, parentUserId: number): ParentPayload | null {
  const parentRow = db.prepare('SELECT id, username, display_name FROM users WHERE id = ? AND role = ?').get(parentUserId, 'parent') as
    | { id: number; username: string; display_name: string }
    | undefined;
  if (!parentRow) return null;

  const linked = db
    .prepare(
      `SELECT s.id, s.name, s.roll_no, s.photo_path, c.name AS class_name
       FROM parent_children pc
       JOIN students s ON s.id = pc.student_id
       LEFT JOIN classes c ON c.id = s.class_id
       WHERE pc.parent_user_id = ? ORDER BY s.name`
    )
    .all(parentUserId) as {
    id: number;
    name: string;
    roll_no: string;
    photo_path: string;
    class_name: string | null;
  }[];

  const children: ParentChildSummary[] = linked.map((s) => {
    const att = db.prepare(`SELECT status FROM attendance WHERE student_id = ?`).all(s.id) as { status: string }[];
    const present = att.filter((a) => a.status === 'present').length;
    const attendancePct = att.length ? Math.round((present / att.length) * 1000) / 10 : 0;
    const feeDue = (
      db
        .prepare(`SELECT COALESCE(SUM(amount - paid_amount), 0) AS due FROM fees WHERE student_id = ? AND status != 'paid'`)
        .get(s.id) as { due: number }
    ).due;
    const pendingLeaves = (
      db.prepare(`SELECT COUNT(*) AS c FROM leaves WHERE student_id = ? AND status = 'pending'`).get(s.id) as { c: number }
    ).c;
    const uploaded = new Set(
      (
        db.prepare(`SELECT doc_type FROM documents WHERE owner_type = 'student' AND owner_id = ?`).all(s.id) as { doc_type: string }[]
      ).map((d) => d.doc_type)
    );
    const missingDocs = STUDENT_DOC_CHECKLIST.filter((t) => !uploaded.has(t));
    return {
      studentId: s.id,
      name: s.name,
      className: s.class_name ?? '',
      rollNo: s.roll_no,
      photoPath: s.photo_path,
      attendancePct,
      feeDue,
      pendingLeaves,
      missingDocs,
    };
  });

  const totalFeesDue = children.reduce((sum, c) => sum + c.feeDue, 0);
  return {
    parent: { id: parentRow.id, username: parentRow.username, displayName: parentRow.display_name },
    children,
    totalFeesDue,
  };
}
