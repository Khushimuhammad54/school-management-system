'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import { formatPKR } from '@/lib/utils';

// B1 tabs (built by another agent) — loaded dynamically to keep the initial bundle small.
const StudentsTab = dynamic(() => import('@/components/admin/StudentsTab'), { ssr: false });
const TeachersTab = dynamic(() => import('@/components/admin/TeachersTab'), { ssr: false });
const ClassesTab = dynamic(() => import('@/components/admin/ClassesTab'), { ssr: false });
const TimetableTab = dynamic(() => import('@/components/admin/TimetableTab'), { ssr: false });
const DocumentsTab = dynamic(() => import('@/components/admin/DocumentsTab'), { ssr: false });
const SettingsTab = dynamic(() => import('@/components/admin/SettingsTab'), { ssr: false });

// B2 tabs (this agent).
const FeesTab = dynamic(() => import('@/components/admin/FeesTab'), { ssr: false });
const AttendanceTab = dynamic(() => import('@/components/admin/AttendanceTab'), { ssr: false });
const ExamsTab = dynamic(() => import('@/components/admin/ExamsTab'), { ssr: false });
const LeavesTab = dynamic(() => import('@/components/admin/LeavesTab'), { ssr: false });
const SmsTab = dynamic(() => import('@/components/admin/SmsTab'), { ssr: false });
const GroupsTab = dynamic(() => import('@/components/admin/GroupsTab'), { ssr: false });
const OnlineClassesTab = dynamic(() => import('@/components/admin/OnlineClassesTab'), { ssr: false });
const LoginsTab = dynamic(() => import('@/components/admin/LoginsTab'), { ssr: false });
const ViewPanelsTab = dynamic(() => import('@/components/admin/ViewPanelsTab'), { ssr: false });

const TABS = [
  'Dashboard',
  'View Panels',
  'Students',
  'Teachers',
  'Classes',
  'Timetable',
  'Fees',
  'Attendance',
  'Exams',
  'Leaves',
  'Logins',
  'Documents',
  'SMS',
  'Groups',
  'Online Classes',
  'Settings',
] as const;

type TabName = (typeof TABS)[number];

interface Stats {
  students: number;
  teachers: number;
  classes: number;
  feesCollectedThisMonth: number;
  feesPending: number;
  attendanceToday: { present: number; absent: number; total: number };
  pendingLeaves: number;
  upcomingExams: number;
}

interface SmsRow {
  id: number;
  recipient_name: string;
  recipient_phone: string;
  message: string;
  type: string;
  status: string;
  created_at: string;
}

interface ExamRow {
  id: number;
  title: string;
  subject: string;
  exam_date: string;
  class_name: string | null;
}

export default function AdminPanel({ user }: { user: SessionUser }) {
  const [tab, setTab] = useState<TabName>('Dashboard');
  const [stats, setStats] = useState<Stats | null>(null);
  const [recentSms, setRecentSms] = useState<SmsRow[]>([]);
  const [upcoming, setUpcoming] = useState<ExamRow[]>([]);
  const [dashError, setDashError] = useState('');

  const loadDashboard = useCallback(async () => {
    setDashError('');
    try {
      const [sRes, smsRes, exRes] = await Promise.all([
        fetch('/api/admin/stats'),
        fetch('/api/sms?limit=5'),
        fetch('/api/exams?limit=5'),
      ]);
      const sData = await sRes.json();
      if (!sData.ok) throw new Error(sData.error || 'Could not load dashboard statistics.');
      setStats(sData);
      const smsData = await smsRes.json();
      if (smsData.ok) setRecentSms(smsData.rows || []);
      const exData = await exRes.json();
      if (exData.ok) setUpcoming((exData.rows || []).filter((e: ExamRow) => e.exam_date));
    } catch (e) {
      setDashError(e instanceof Error ? e.message : 'Could not load the dashboard.');
    }
  }, []);

  useEffect(() => {
    if (tab === 'Dashboard') loadDashboard();
  }, [tab, loadDashboard]);

  return (
    <div>
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t} type="button" className={`tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>

      {tab === 'Dashboard' && (
        <div>
          <h2>Dashboard</h2>
          <p className="muted">Welcome back, {user.displayName || user.username}.</p>
          {dashError && <p className="error">{dashError}</p>}
          {stats ? (
            <div className="grid4">
              <div className="stat">
                <div className="num">{stats.students}</div>
                <div className="lbl">Active Students</div>
              </div>
              <div className="stat">
                <div className="num">{stats.teachers}</div>
                <div className="lbl">Active Teachers</div>
              </div>
              <div className="stat">
                <div className="num">{stats.classes}</div>
                <div className="lbl">Classes</div>
              </div>
              <div className="stat">
                <div className="num">{formatPKR(stats.feesCollectedThisMonth)}</div>
                <div className="lbl">Fees Collected This Month</div>
              </div>
              <div className="stat">
                <div className="num">{formatPKR(stats.feesPending)}</div>
                <div className="lbl">Fees Pending This Month</div>
              </div>
              <div className="stat">
                <div className="num">
                  {stats.attendanceToday.present} / {stats.attendanceToday.total}
                </div>
                <div className="lbl">Present Today ({stats.attendanceToday.absent} absent)</div>
              </div>
              <div className="stat">
                <div className="num">{stats.pendingLeaves}</div>
                <div className="lbl">Pending Leave Applications</div>
              </div>
              <div className="stat">
                <div className="num">{stats.upcomingExams}</div>
                <div className="lbl">Upcoming Exams</div>
              </div>
            </div>
          ) : (
            !dashError && <p className="muted">Loading statistics…</p>
          )}

          <div className="grid2">
            <div className="card">
              <h3>Recent SMS Activity</h3>
              {recentSms.length === 0 ? (
                <p className="muted">No SMS messages yet.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Recipient</th>
                        <th>Message</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentSms.map((s) => (
                        <tr key={s.id}>
                          <td>{s.recipient_name || s.recipient_phone}</td>
                          <td>{s.message}</td>
                          <td>
                            <span className={`badge ${s.status === 'sent' ? 'badge-green' : 'badge-amber'}`}>{s.status.toUpperCase()}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="btn-row">
                <button className="btn btn-sm btn-secondary" type="button" onClick={() => setTab('SMS')}>
                  Open SMS Center
                </button>
              </div>
            </div>
            <div className="card">
              <h3>Upcoming Exams</h3>
              {upcoming.length === 0 ? (
                <p className="muted">No upcoming exams scheduled.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Exam</th>
                        <th>Subject</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {upcoming.map((e) => (
                        <tr key={e.id}>
                          <td>{e.title}</td>
                          <td>{e.subject || '—'}</td>
                          <td>{e.exam_date}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="btn-row">
                <button className="btn btn-sm btn-secondary" type="button" onClick={() => setTab('Exams')}>
                  Open Exams
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'Students' && <StudentsTab user={user} />}
      {tab === 'View Panels' && <ViewPanelsTab user={user} />}
      {tab === 'Teachers' && <TeachersTab user={user} />}
      {tab === 'Classes' && <ClassesTab user={user} />}
      {tab === 'Timetable' && <TimetableTab user={user} />}
      {tab === 'Fees' && <FeesTab user={user} />}
      {tab === 'Attendance' && <AttendanceTab user={user} />}
      {tab === 'Exams' && <ExamsTab user={user} />}
      {tab === 'Leaves' && <LeavesTab user={user} />}
      {tab === 'Logins' && <LoginsTab user={user} />}
      {tab === 'Documents' && <DocumentsTab user={user} ownerType="admin" ownerId={user.id} ownerName={user.displayName || user.username} />}
      {tab === 'SMS' && <SmsTab user={user} />}
      {tab === 'Groups' && <GroupsTab user={user} />}
      {tab === 'Online Classes' && <OnlineClassesTab user={user} />}
      {tab === 'Settings' && <SettingsTab user={user} />}
    </div>
  );
}
