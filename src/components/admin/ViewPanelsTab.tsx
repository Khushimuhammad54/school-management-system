'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import type { SessionUser } from '@/lib/auth';

// The real role panels, reused in read-only "view as" mode.
const TeacherPanel = dynamic(() => import('@/components/teacher/TeacherPanel'), { ssr: false });
const StudentPanel = dynamic(() => import('@/components/student/StudentPanel'), { ssr: false });

interface TeacherOption {
  id: number;
  name: string;
  subject: string;
  username: string;
}
interface StudentOption {
  id: number;
  name: string;
  rollNo: string;
  className: string;
}
interface ParentOption {
  id: number;
  username: string;
  displayName: string;
  childrenCount: number;
}

type SubTab = 'teacher' | 'student';
type StudentTarget = { kind: 'student'; id: number; label: string } | { kind: 'parent'; id: number; label: string };

export default function ViewPanelsTab({ user }: { user: SessionUser }) {
  const [subTab, setSubTab] = useState<SubTab>('teacher');
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [parents, setParents] = useState<ParentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedTeacherId, setSelectedTeacherId] = useState<number | null>(null);
  const [selectedTarget, setSelectedTarget] = useState<StudentTarget | null>(null);

  useEffect(() => {
    setLoading(true);
    setError('');
    fetch('/api/admin/view-as?action=list')
      .then((r) => r.json())
      .then((d) => {
        if (!d.ok) throw new Error(d.error || 'Could not load the list of panels.');
        setTeachers(d.teachers as TeacherOption[]);
        setStudents(d.students as StudentOption[]);
        setParents(d.parents as ParentOption[]);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the list of panels.'))
      .finally(() => setLoading(false));
  }, []);

  const selectedTeacher = teachers.find((t) => t.id === selectedTeacherId) ?? null;

  // Stable view-as objects: the panels re-fetch whenever the object identity
  // changes, so these must be memoised on the selected id only.
  const teacherViewAs = useMemo(
    () => (selectedTeacherId ? { teacherId: selectedTeacherId } : undefined),
    [selectedTeacherId]
  );
  const teacherViewUser = useMemo<SessionUser | null>(() => {
    if (!selectedTeacher) return null;
    return {
      id: 0,
      username: selectedTeacher.username || selectedTeacher.name,
      role: 'teacher',
      refId: selectedTeacher.id,
      displayName: selectedTeacher.name,
    };
  }, [selectedTeacher]);

  const studentViewAs = useMemo(() => {
    if (!selectedTarget) return undefined;
    return selectedTarget.kind === 'student'
      ? ({ mode: 'student', studentId: selectedTarget.id } as const)
      : ({ mode: 'parent', parentId: selectedTarget.id } as const);
  }, [selectedTarget]);
  const studentViewUser = useMemo<SessionUser | null>(() => {
    if (!selectedTarget) return null;
    if (selectedTarget.kind === 'student') {
      const s = students.find((x) => x.id === selectedTarget.id);
      return {
        id: 0,
        username: s?.name ?? selectedTarget.label,
        role: 'student',
        refId: selectedTarget.id,
        displayName: s?.name ?? selectedTarget.label,
      };
    }
    const p = parents.find((x) => x.id === selectedTarget.id);
    return {
      id: selectedTarget.id,
      username: p?.username ?? selectedTarget.label,
      role: 'parent',
      refId: null,
      displayName: p?.displayName || p?.username || selectedTarget.label,
    };
  }, [selectedTarget, students, parents]);

  const exitTeacherView = () => setSelectedTeacherId(null);
  const exitStudentView = () => setSelectedTarget(null);

  return (
    <div>
      <h2>View Panels</h2>
      <p className="muted">
        Open any teacher&apos;s or student / parent panel exactly as they see it. The viewed panel is read-only — no
        attendance, marks, leave decisions or other changes can be made from it. Your own admin access is unchanged.
      </p>

      {selectedTeacherId && selectedTeacher && teacherViewAs && teacherViewUser ? (
        <div>
          <div className="view-as-banner">
            <span>
              <strong>Viewing as {selectedTeacher.name} (Teacher)</strong> — Read-only. You are seeing this
              teacher&apos;s panel exactly as they see it.
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={exitTeacherView}>
              Back to Admin Panel
            </button>
          </div>
          <TeacherPanel user={teacherViewUser} viewAs={teacherViewAs} />
        </div>
      ) : selectedTarget && studentViewAs && studentViewUser ? (
        <div>
          <div className="view-as-banner">
            <span>
              <strong>
                Viewing as {selectedTarget.label} ({selectedTarget.kind === 'parent' ? 'Parent Panel' : 'Student Panel'})
              </strong>{' '}
              — Read-only. You are seeing this panel exactly as {selectedTarget.kind === 'parent' ? 'the parent' : 'the student'}{' '}
              sees it.
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={exitStudentView}>
              Back to Admin Panel
            </button>
          </div>
          <StudentPanel user={studentViewUser} viewAs={studentViewAs} />
        </div>
      ) : (
        <div>
          <div className="tabs">
            <button
              type="button"
              className={`tab${subTab === 'teacher' ? ' active' : ''}`}
              onClick={() => setSubTab('teacher')}
            >
              Teacher Panel
            </button>
            <button
              type="button"
              className={`tab${subTab === 'student' ? ' active' : ''}`}
              onClick={() => setSubTab('student')}
            >
              Student / Parent Panel
            </button>
          </div>

          {error && <div className="error">{error}</div>}
          {loading && <p className="muted">Loading…</p>}

          {!loading && !error && subTab === 'teacher' && (
            <div className="card">
              <h3>View a Teacher Panel</h3>
              {teachers.length === 0 && <p className="muted">No active teachers yet.</p>}
              <label className="label" htmlFor="view-teacher">
                Teacher
              </label>
              <select
                id="view-teacher"
                className="select"
                value=""
                onChange={(e) => {
                  const id = Number(e.target.value);
                  if (id) setSelectedTeacherId(id);
                }}
              >
                <option value="">Select a teacher…</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.subject ? ` — ${t.subject}` : ''}
                    {t.username ? ` (${t.username})` : ''}
                  </option>
                ))}
              </select>
              <p className="muted">Their classes, students, timetable, attendance, leaves and documents will open read-only.</p>
            </div>
          )}

          {!loading && !error && subTab === 'student' && (
            <div className="card">
              <h3>View a Student / Parent Panel</h3>
              {(students.length === 0 && parents.length === 0) && <p className="muted">No students or parent accounts yet.</p>}
              <label className="label" htmlFor="view-student">
                Student or Parent
              </label>
              <select
                id="view-student"
                className="select"
                value=""
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) return;
                  const [kind, id] = v.split(':');
                  const numId = Number(id);
                  if (kind === 'student') {
                    const s = students.find((x) => x.id === numId);
                    if (s) setSelectedTarget({ kind: 'student', id: numId, label: s.name });
                  } else if (kind === 'parent') {
                    const p = parents.find((x) => x.id === numId);
                    if (p) setSelectedTarget({ kind: 'parent', id: numId, label: p.displayName || p.username });
                  }
                }}
              >
                <option value="">Select a student or parent…</option>
                <optgroup label="Students">
                  {students.map((s) => (
                    <option key={`s-${s.id}`} value={`student:${s.id}`}>
                      {s.name}
                      {s.className ? ` — ${s.className}` : ''}
                      {s.rollNo ? ` (Roll No ${s.rollNo})` : ''}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Parents">
                  {parents.map((p) => (
                    <option key={`p-${p.id}`} value={`parent:${p.id}`}>
                      {p.displayName || p.username} ({p.username}) — {p.childrenCount} {p.childrenCount === 1 ? 'child' : 'children'}
                    </option>
                  ))}
                </optgroup>
              </select>
              <p className="muted">
                A student&apos;s panel shows their fees, attendance, results, report card, leave and documents. A
                parent&apos;s panel shows all of their linked children.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
