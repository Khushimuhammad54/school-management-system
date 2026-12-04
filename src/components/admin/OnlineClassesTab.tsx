'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import { todayISO } from '@/lib/utils';

interface ClassRow {
  id: number;
  name: string;
  section: string;
}

interface OnlineClassRow {
  id: number;
  title: string;
  class_id: number;
  subject: string;
  class_date: string;
  class_time: string;
  meet_link: string;
  type: string;
  video_url: string;
  video_path: string;
  status: string;
  class_name: string | null;
  class_section: string | null;
}

export default function OnlineClassesTab({ user }: { user: SessionUser }) {
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [rows, setRows] = useState<OnlineClassRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const [title, setTitle] = useState('');
  const [classId, setClassId] = useState<number>(0);
  const [subject, setSubject] = useState('');
  const [classDate, setClassDate] = useState(todayISO());
  const [classTime, setClassTime] = useState('');
  const [meetLink, setMeetLink] = useState('');
  const [type, setType] = useState<'live' | 'recorded'>('live');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [acting, setActing] = useState<number | null>(null);

  const isTeacher = user.role === 'teacher';
  const canManage = user.role === 'admin' || isTeacher;

  const load = useCallback(async (p: number) => {
    setLoading(true);
    setErrMsg('');
    try {
      const res = await fetch(`/api/online-classes?page=${p}&limit=25`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load online classes.');
      setRows(data.rows || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Could not load online classes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch('/api/classes?limit=100')
      .then((r) => r.json())
      .then((data) => {
        if (data.ok && Array.isArray(data.rows)) {
          setClasses(data.rows);
          if (data.rows.length > 0) setClassId(data.rows[0].id);
        }
      })
      .catch(() => {});
    load(1);
  }, [load]);

  useEffect(() => {
    load(page);
  }, [page, load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    if (videoFile && videoFile.size > 45 * 1024 * 1024) {
      setErrMsg('Video file must be smaller than 45 MB.');
      return;
    }
    setCreating(true);
    try {
      let res: Response;
      if (videoFile) {
        const form = new FormData();
        form.append('title', title);
        form.append('classId', String(classId));
        form.append('subject', subject);
        form.append('classDate', classDate);
        form.append('classTime', classTime);
        form.append('meetLink', meetLink);
        form.append('type', type);
        form.append('videoUrl', videoUrl);
        form.append('video', videoFile);
        res = await fetch('/api/online-classes', { method: 'POST', body: form });
      } else {
        res = await fetch('/api/online-classes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, classId, subject, classDate, classTime, meetLink, type, videoUrl }),
        });
      }
      const data = await res.json();
      if (!data.ok) {
        setErrMsg(data.error || 'Online class could not be scheduled.');
        return;
      }
      setMsg(
        `Online class scheduled.${data.alertsQueued ? ` ${data.alertsQueued} parent SMS alert(s) queued.` : ''}`
      );
      setTitle('');
      setSubject('');
      setMeetLink('');
      setVideoUrl('');
      setVideoFile(null);
      load(page);
    } finally {
      setCreating(false);
    }
  }

  async function startEnd(id: number, action: 'start' | 'end') {
    setActing(id);
    setMsg('');
    setErrMsg('');
    const res = await fetch('/api/online-classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, id }),
    });
    const data = await res.json();
    setActing(null);
    if (!data.ok) {
      setErrMsg(data.error || `Could not ${action} the class.`);
      return;
    }
    setMsg(action === 'start' ? 'Live class started.' : 'Class ended.');
    load(page);
  }

  async function remove(id: number, clsTitle: string) {
    if (!window.confirm(`Delete the online class "${clsTitle}"?`)) return;
    const res = await fetch(`/api/online-classes?id=${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!data.ok) {
      setErrMsg(data.error || 'Online class could not be deleted.');
      return;
    }
    setMsg('Online class deleted.');
    load(page);
  }

  const statusBadge = (s: string) => (s === 'live' ? 'badge-red' : s === 'scheduled' ? 'badge-blue' : 'badge-grey');

  return (
    <div>
      <h2>Online Classes</h2>
      <p className="muted">Schedule live classes with a Zoom or Google Meet link, or add recorded classes by video link or upload. Only the class teacher can start a live class.</p>
      {msg && <p className="success">{msg}</p>}
      {errMsg && <p className="error">{errMsg}</p>}

      {canManage && (
        <div className="card">
          <h3>Schedule a Class</h3>
          <form onSubmit={create}>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="oc-title">Title</label>
                <input id="oc-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Mathematics — Chapter 5" required />
              </div>
              <div>
                <label className="label" htmlFor="oc-class">Class</label>
                <select id="oc-class" className="select" value={classId} onChange={(e) => setClassId(Number(e.target.value))}>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.section ? ` (${c.section})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="oc-subject">Subject</label>
                <input id="oc-subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Mathematics" />
              </div>
              <div>
                <label className="label" htmlFor="oc-date">Date</label>
                <input id="oc-date" className="input" type="date" value={classDate} onChange={(e) => setClassDate(e.target.value)} required />
              </div>
              <div>
                <label className="label" htmlFor="oc-time">Time</label>
                <input id="oc-time" className="input" type="time" value={classTime} onChange={(e) => setClassTime(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="oc-type">Type</label>
                <select id="oc-type" className="select" value={type} onChange={(e) => setType(e.target.value as 'live' | 'recorded')}>
                  <option value="live">Live Class</option>
                  <option value="recorded">Recorded Class</option>
                </select>
              </div>
            </div>
            {type === 'live' ? (
              <div>
                <label className="label" htmlFor="oc-meet">Meeting Link (Zoom / Google Meet)</label>
                <input id="oc-meet" className="input" type="url" value={meetLink} onChange={(e) => setMeetLink(e.target.value)} placeholder="https://meet.google.com/…" required />
              </div>
            ) : (
              <>
                <div>
                  <label className="label" htmlFor="oc-video-url">Video Link (YouTube / Google Drive)</label>
                  <input id="oc-video-url" className="input" type="url" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://…" />
                </div>
                <div>
                  <label className="label" htmlFor="oc-video-file">Or upload a video (max 45 MB)</label>
                  <input
                    id="oc-video-file"
                    className="input"
                    type="file"
                    accept="video/*"
                    onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
                  />
                  {videoFile && <p className="muted">Selected: {videoFile.name}</p>}
                </div>
              </>
            )}
            <div className="btn-row">
              <button className="btn" type="submit" disabled={creating}>
                {creating ? 'Saving…' : 'Schedule Class'}
              </button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <p className="muted">Loading online classes…</p>
      ) : rows.length === 0 ? (
        <p className="muted">No online classes scheduled yet.</p>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Class</th>
                  <th>Subject</th>
                  <th>Date / Time</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>{c.title}</td>
                    <td>
                      {c.class_name || '—'}
                      {c.class_section ? ` (${c.class_section})` : ''}
                    </td>
                    <td>{c.subject || '—'}</td>
                    <td>
                      {c.class_date}
                      {c.class_time ? ` at ${c.class_time}` : ''}
                    </td>
                    <td>{c.type === 'live' ? 'Live' : 'Recorded'}</td>
                    <td>
                      <span className={`badge ${statusBadge(c.status)}`}>{c.status.toUpperCase()}</span>
                    </td>
                    <td>
                      <span className="btn-row" style={{ margin: 0 }}>
                        {c.type === 'live' && c.meet_link && c.status === 'live' && (
                          <a className="btn btn-sm btn-green" href={c.meet_link} target="_blank" rel="noreferrer">
                            Join
                          </a>
                        )}
                        {c.type === 'live' && c.meet_link && c.status === 'scheduled' && (
                          <a className="btn btn-sm btn-secondary" href={c.meet_link} target="_blank" rel="noreferrer">
                            Meeting Link
                          </a>
                        )}
                        {c.type === 'recorded' && c.video_url && (
                          <a className="btn btn-sm btn-secondary" href={c.video_url} target="_blank" rel="noreferrer">
                            Watch
                          </a>
                        )}
                        {isTeacher && c.type === 'live' && c.status === 'scheduled' && (
                          <button className="btn btn-sm btn-green" type="button" disabled={acting === c.id} onClick={() => startEnd(c.id, 'start')}>
                            Start Live Class
                          </button>
                        )}
                        {c.status === 'live' && (isTeacher || user.role === 'admin') && (
                          <button className="btn btn-sm btn-danger" type="button" disabled={acting === c.id} onClick={() => startEnd(c.id, 'end')}>
                            End Class
                          </button>
                        )}
                        {user.role === 'admin' && (
                          <button className="btn btn-sm btn-danger" type="button" onClick={() => remove(c.id, c.title)}>
                            Delete
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="btn-row">
            <span className="muted">
              Page {page} of {pages} — {total} class(es)
            </span>
            <button className="btn btn-sm btn-secondary" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button className="btn btn-sm btn-secondary" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}
