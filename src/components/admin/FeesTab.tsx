'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import { monthKey, monthLabel } from '@/lib/utils';

interface FeeRow {
  id: number;
  student_id: number;
  month: string;
  amount: number;
  paid_amount: number;
  status: string;
  paid_date: string;
  student_name: string;
  father_name: string;
  roll_no: string;
  class_name: string | null;
  class_section: string | null;
}

export default function FeesTab({ user }: { user: SessionUser }) {
  const [month, setMonth] = useState(monthKey());
  const [rows, setRows] = useState<FeeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [payAmounts, setPayAmounts] = useState<Record<number, string>>({});
  const [paying, setPaying] = useState<number | null>(null);
  void user;

  const load = useCallback(async (m: string, p: number) => {
    setLoading(true);
    setErrMsg('');
    try {
      const res = await fetch(`/api/fees?month=${m}&page=${p}&limit=25`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load fees.');
      setRows(data.rows || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : 'Could not load fees.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(month, page);
  }, [month, page, load]);

  async function generate() {
    setMsg('');
    setErrMsg('');
    const res = await fetch('/api/fees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'generate', month }),
    });
    const data = await res.json();
    if (!data.ok) {
      setErrMsg(data.error || 'Could not generate challans.');
      return;
    }
    setMsg(`Generated ${data.created} challan(s) for ${monthLabel(month)}. ${data.remindersQueued} fee reminder SMS queued.`);
    load(month, page);
  }

  async function pay(fee: FeeRow) {
    const amount = Number(payAmounts[fee.id] || 0);
    if (!amount || amount <= 0) {
      setErrMsg('Please enter a payment amount greater than zero.');
      return;
    }
    setPaying(fee.id);
    setMsg('');
    setErrMsg('');
    const res = await fetch('/api/fees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pay', feeId: fee.id, amount }),
    });
    const data = await res.json();
    setPaying(null);
    if (!data.ok) {
      setErrMsg(data.error || 'Payment could not be recorded.');
      return;
    }
    setMsg(`Payment of Rs ${amount.toLocaleString('en-PK')} recorded for ${fee.student_name}.`);
    setPayAmounts((prev) => ({ ...prev, [fee.id]: '' }));
    load(month, page);
  }

  const statusBadge = (s: string) =>
    s === 'paid' ? 'badge-green' : s === 'partial' ? 'badge-amber' : 'badge-red';

  return (
    <div>
      <h2>Fees</h2>
      <p className="muted">Generate monthly challans, record payments and download challan PDFs.</p>
      {msg && <p className="success">{msg}</p>}
      {errMsg && <p className="error">{errMsg}</p>}
      <div className="card">
        <div className="form-row">
          <div>
            <label className="label" htmlFor="fees-month">Fee Month</label>
            <input
              id="fees-month"
              className="input"
              type="month"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>
        <div className="btn-row">
          <button className="btn" type="button" onClick={generate}>
            Generate Challans for {monthLabel(month)}
          </button>
          <a className="btn btn-secondary" href={`/api/fees/challan-all?month=${month}`} target="_blank" rel="noreferrer">
            Print All Challans
          </a>
        </div>
      </div>

      {loading ? (
        <p className="muted">Loading fees…</p>
      ) : rows.length === 0 ? (
        <p className="muted">No challans found for {monthLabel(month)}. Generate challans to create them.</p>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Class</th>
                  <th>Month</th>
                  <th>Amount</th>
                  <th>Paid</th>
                  <th>Balance</th>
                  <th>Status</th>
                  <th>Pay</th>
                  <th>Challan</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((f) => {
                  const balance = Math.max(0, f.amount - (f.paid_amount || 0));
                  return (
                    <tr key={f.id}>
                      <td>
                        {f.student_name}
                        <br />
                        <span className="muted">Roll {f.roll_no || '—'}</span>
                      </td>
                      <td>
                        {f.class_name || '—'}
                        {f.class_section ? ` (${f.class_section})` : ''}
                      </td>
                      <td>{monthLabel(f.month)}</td>
                      <td>Rs {f.amount.toLocaleString('en-PK')}</td>
                      <td>Rs {(f.paid_amount || 0).toLocaleString('en-PK')}</td>
                      <td>Rs {balance.toLocaleString('en-PK')}</td>
                      <td>
                        <span className={`badge ${statusBadge(f.status)}`}>{f.status.toUpperCase()}</span>
                      </td>
                      <td>
                        {f.status !== 'paid' && (
                          <span className="btn-row" style={{ margin: 0 }}>
                            <input
                              className="input"
                              style={{ width: 110 }}
                              type="number"
                              min={1}
                              placeholder="Amount"
                              value={payAmounts[f.id] || ''}
                              onChange={(e) => setPayAmounts((prev) => ({ ...prev, [f.id]: e.target.value }))}
                            />
                            <button className="btn btn-sm btn-green" type="button" disabled={paying === f.id} onClick={() => pay(f)}>
                              {paying === f.id ? 'Saving…' : 'Record Payment'}
                            </button>
                          </span>
                        )}
                      </td>
                      <td>
                        <a className="btn btn-sm btn-secondary" href={`/api/fees/challan?feeId=${f.id}`} target="_blank" rel="noreferrer">
                          Challan PDF
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="btn-row">
            <span className="muted">
              Page {page} of {pages} — {total} challan(s)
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
