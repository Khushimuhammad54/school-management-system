'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import { monthKey, monthLabel } from '@/lib/utils';

interface SmsRow {
  id: number;
  recipient_name: string;
  recipient_phone: string;
  message: string;
  type: string;
  status: string;
  created_at: string;
}

interface SmsSettings {
  absent_alert: number;
  fee_reminder: number;
  result_alert: number;
  online_class_alert: number;
}

const TOGGLES: { key: keyof SmsSettings; label: string; hint: string }[] = [
  { key: 'absent_alert', label: 'Absent Alerts', hint: 'Send an SMS to the parent when a student is marked absent.' },
  { key: 'fee_reminder', label: 'Fee Reminders', hint: 'Send an SMS to the parent when a fee challan is generated.' },
  { key: 'result_alert', label: 'Result Alerts', hint: 'Send an SMS to the parent when exam marks are saved.' },
  { key: 'online_class_alert', label: 'Online Class Alerts', hint: 'Send an SMS to parents when a live online class is scheduled.' },
];

export default function SmsTab({ user }: { user: SessionUser }) {
  const [settings, setSettings] = useState<SmsSettings>({ absent_alert: 1, fee_reminder: 1, result_alert: 1, online_class_alert: 1 });
  const [rows, setRows] = useState<SmsRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [bulkMonth, setBulkMonth] = useState(monthKey());
  const [marking, setMarking] = useState<number | null>(null);
  void user;

  const load = useCallback(async (p: number, status: string) => {
    setLoading(true);
    setErrMsg('');
    try {
      const res = await fetch(`/api/sms?page=${p}&limit=25${status ? `&status=${status}` : ''}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load the SMS log.');
      setRows(data.rows || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
      if (data.settings) setSettings(data.settings);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Could not load the SMS log.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(page, statusFilter);
  }, [page, statusFilter, load]);

  async function saveSettings(next: SmsSettings) {
    setSettings(next);
    const res = await fetch('/api/sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'settings', ...next }),
    });
    const data = await res.json();
    if (!data.ok) {
      setErrMsg(data.error || 'Settings could not be saved.');
      return;
    }
    setMsg('Auto SMS Alerts settings saved.');
  }

  async function markSent(id: number) {
    setMarking(id);
    const res = await fetch('/api/sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mark-sent', id }),
    });
    const data = await res.json();
    setMarking(null);
    if (!data.ok) {
      setErrMsg(data.error || 'Could not mark the SMS as sent.');
      return;
    }
    setMsg('SMS marked as sent.');
    load(page, statusFilter);
  }

  async function bulkReminders() {
    setMsg('');
    setErrMsg('');
    const res = await fetch('/api/sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'bulk-reminders', month: bulkMonth }),
    });
    const data = await res.json();
    if (!data.ok) {
      setErrMsg(data.error || 'Bulk reminders could not be queued.');
      return;
    }
    setMsg(`Queued ${data.queued} fee reminder SMS for ${monthLabel(bulkMonth)} (${data.skipped} skipped as already queued or without a phone number).`);
    load(page, statusFilter);
  }

  return (
    <div>
      <h2>SMS Center</h2>
      <p className="muted">
        Messages are sent from your own phone — open the Send from Phone link to compose the SMS in your Messages app, then mark it as sent. No SMS gateway is used.
      </p>
      {msg && <p className="success">{msg}</p>}
      {errMsg && <p className="error">{errMsg}</p>}

      <div className="card">
        <h3>Auto SMS Alerts</h3>
        {TOGGLES.map((t) => (
          <label key={t.key} className="check-row">
            <input
              type="checkbox"
              checked={settings[t.key] === 1}
              onChange={(e) => saveSettings({ ...settings, [t.key]: e.target.checked ? 1 : 0 })}
            />
            <span>
              <strong>{t.label}</strong> — <span className="muted">{t.hint}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="card">
        <h3>Bulk Fee Reminders</h3>
        <div className="form-row">
          <div>
            <label className="label" htmlFor="sms-bulk-month">Month</label>
            <input id="sms-bulk-month" className="input" type="month" value={bulkMonth} onChange={(e) => setBulkMonth(e.target.value)} />
          </div>
        </div>
        <div className="btn-row">
          <button className="btn" type="button" onClick={bulkReminders}>
            Queue Fee Reminders for {monthLabel(bulkMonth)}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="form-row">
          <div>
            <label className="label" htmlFor="sms-status">Status</label>
            <select
              id="sms-status"
              className="select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              <option value="queued">Queued</option>
              <option value="sent">Sent</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <p className="muted">Loading SMS log…</p>
      ) : rows.length === 0 ? (
        <p className="muted">No SMS messages yet.</p>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Recipient</th>
                  <th>Phone</th>
                  <th>Message</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <td>{s.recipient_name || '—'}</td>
                    <td>{s.recipient_phone}</td>
                    <td>{s.message}</td>
                    <td>{s.type}</td>
                    <td>
                      <span className={`badge ${s.status === 'sent' ? 'badge-green' : 'badge-amber'}`}>{s.status.toUpperCase()}</span>
                    </td>
                    <td>
                      {s.status !== 'sent' && (
                        <span className="btn-row" style={{ margin: 0 }}>
                          <a className="btn btn-sm btn-green" href={`sms:${s.recipient_phone}?body=${encodeURIComponent(s.message)}`}>
                            Send from Phone
                          </a>
                          <button className="btn btn-sm btn-secondary" type="button" disabled={marking === s.id} onClick={() => markSent(s.id)}>
                            {marking === s.id ? 'Saving…' : 'Mark Sent'}
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="btn-row">
            <span className="muted">
              Page {page} of {pages} — {total} message(s)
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
