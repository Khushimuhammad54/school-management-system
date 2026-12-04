'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';

interface Member {
  name: string;
  role: string;
  phone: string;
  studentName?: string;
}

interface Group {
  classId: number;
  className: string;
  members: Member[];
}

interface HistoryRow {
  id: number;
  message: string;
  recipients_count: number;
  sms_queued: number;
  created_at: string;
}

export default function GroupsTab({ user }: { user: SessionUser }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<number>(0);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  void user;

  const loadHistory = useCallback(async (classId: number) => {
    if (!classId) return;
    const res = await fetch(`/api/groups?action=messages&classId=${classId}&limit=25`);
    const data = await res.json();
    if (data.ok) setHistory(data.rows || []);
  }, []);

  useEffect(() => {
    setLoading(true);
    fetch('/api/groups')
      .then((r) => r.json())
      .then((data) => {
        if (data.ok && Array.isArray(data.groups)) {
          setGroups(data.groups);
          if (data.groups.length > 0) {
            setSelectedClassId(data.groups[0].classId);
            loadHistory(data.groups[0].classId);
          }
        } else if (!data.ok) {
          setErrMsg(data.error || 'Could not load class groups.');
        }
      })
      .catch(() => setErrMsg('Could not load class groups.'))
      .finally(() => setLoading(false));
  }, [loadHistory]);

  const selected = groups.find((g) => g.classId === selectedClassId);

  function selectGroup(classId: number) {
    setSelectedClassId(classId);
    loadHistory(classId);
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim()) {
      setErrMsg('Please write a message.');
      return;
    }
    setSending(true);
    setMsg('');
    setErrMsg('');
    const res = await fetch('/api/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId: selectedClassId, message }),
    });
    const data = await res.json();
    setSending(false);
    if (!data.ok) {
      setErrMsg(data.error || 'Message could not be sent.');
      return;
    }
    setMsg(`Message queued as SMS for ${data.sms_queued} member(s). Send each one from your phone in the SMS Center.`);
    setMessage('');
    loadHistory(selectedClassId);
  }

  return (
    <div>
      <h2>Class Groups</h2>
      <p className="muted">One group per class — parents, the class teacher and lecture teachers. A group message is queued as an SMS for every member phone; parents receive it with their child&apos;s name included.</p>
      {msg && <p className="success">{msg}</p>}
      {errMsg && <p className="error">{errMsg}</p>}

      {loading ? (
        <p className="muted">Loading groups…</p>
      ) : groups.length === 0 ? (
        <p className="muted">No class groups yet.</p>
      ) : (
        <>
          <div className="tabs">
            {groups.map((g) => (
              <button key={g.classId} type="button" className={`tab${g.classId === selectedClassId ? ' active' : ''}`} onClick={() => selectGroup(g.classId)}>
                {g.className} ({g.members.length})
              </button>
            ))}
          </div>

          {selected && (
            <>
              <div className="card">
                <h3>{selected.className} — Members</h3>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Role</th>
                        <th>Phone</th>
                        <th>Student</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.members.map((m, i) => (
                        <tr key={`${m.phone}-${i}`}>
                          <td>{m.name}</td>
                          <td>{m.role}</td>
                          <td>{m.phone || '—'}</td>
                          <td>{m.studentName || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="card">
                <h3>Send Group Message</h3>
                <form onSubmit={sendMessage}>
                  <label className="label" htmlFor="group-message">Message</label>
                  <textarea
                    id="group-message"
                    className="textarea"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Write a message for the whole class group…"
                    required
                  />
                  <div className="btn-row">
                    <button className="btn" type="submit" disabled={sending}>
                      {sending ? 'Sending…' : 'Send to Group'}
                    </button>
                  </div>
                </form>
              </div>

              <h3>Message History</h3>
              {history.length === 0 ? (
                <p className="muted">No group messages sent yet.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Message</th>
                        <th>Recipients</th>
                        <th>SMS Queued</th>
                        <th>Sent At</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((h) => (
                        <tr key={h.id}>
                          <td>{h.message}</td>
                          <td>{h.recipients_count}</td>
                          <td>{h.sms_queued}</td>
                          <td>{h.created_at}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
