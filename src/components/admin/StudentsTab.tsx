'use client';

import { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import type { SessionUser } from '@/lib/auth';
import { formatPKR } from '@/lib/utils';
import DocumentsTab from './DocumentsTab';
import IdCard from '@/components/shared/IdCard';

const PAGE_LIMIT = 25;

interface StudentRow {
  id: number;
  name: string;
  father_name: string;
  parent_name: string;
  parent_phone: string;
  class_id: number | null;
  class_name: string | null;
  class_section: string | null;
  roll_no: string;
  admission_date: string;
  monthly_fee: number;
  address: string;
  photo_path: string;
  card_code: string;
  status: string;
  fee_due: number;
}

interface ClassRow {
  id: number;
  name: string;
  section: string;
  monthly_fee: number;
}

interface ImportResult {
  added: number;
  skipped: number;
  createdClasses: string[];
  errors: { row: number; reason: string }[];
}

const EMPTY_FORM = {
  name: '',
  father_name: '',
  parent_name: '',
  parent_phone: '',
  class_id: '',
  roll_no: '',
  admission_date: '',
  monthly_fee: '',
  address: '',
  status: 'active',
};

export default function StudentsTab({ user }: { user: SessionUser }) {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<StudentRow | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [docStudent, setDocStudent] = useState<StudentRow | null>(null);
  const [idCardStudent, setIdCardStudent] = useState<StudentRow | null>(null);

  // Import state
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([]);
  const [previewTotal, setPreviewTotal] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  const load = useCallback(async (p: number, q: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/students?page=${p}&limit=${PAGE_LIMIT}&search=${encodeURIComponent(q)}`
      );
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load students.');
      setStudents(data.rows || []);
      setTotal(data.total || 0);
      setPages(data.pages || 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load students.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadClasses = useCallback(async () => {
    try {
      const res = await fetch('/api/classes?page=1&limit=100');
      const data = await res.json();
      if (data.ok) setClasses(data.rows || []);
    } catch {
      // Class list is optional for the form; ignore failures here.
    }
  }, []);

  useEffect(() => {
    load(page, search);
  }, [load, page, search]);

  useEffect(() => {
    loadClasses();
  }, [loadClasses]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  function openEdit(s: StudentRow) {
    setEditing(s);
    setForm({
      name: s.name,
      father_name: s.father_name || '',
      parent_name: s.parent_name || '',
      parent_phone: s.parent_phone || '',
      class_id: s.class_id ? String(s.class_id) : '',
      roll_no: s.roll_no || '',
      admission_date: s.admission_date || '',
      monthly_fee: s.monthly_fee ? String(s.monthly_fee) : '',
      address: s.address || '',
      status: s.status || 'active',
    });
    setShowForm(true);
    setError('');
    setSuccess('');
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        father_name: form.father_name.trim(),
        parent_name: form.parent_name.trim(),
        parent_phone: form.parent_phone.trim(),
        class_id: form.class_id ? Number(form.class_id) : null,
        roll_no: form.roll_no.trim(),
        admission_date: form.admission_date,
        monthly_fee: form.monthly_fee === '' ? 0 : Number(form.monthly_fee),
        address: form.address.trim(),
        status: form.status,
      };
      const url = editing ? `/api/students/${editing.id}` : '/api/students';
      const res = await fetch(url, {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not save the student.');
      setSuccess(editing ? 'Student updated successfully.' : `Student added successfully. Card code: ${data.student?.card_code || ''}`);
      setShowForm(false);
      setEditing(null);
      await load(page, search);
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Could not save the student.');
    } finally {
      setSaving(false);
    }
  }

  async function removeStudent(s: StudentRow) {
    if (!window.confirm(`Delete student "${s.name}"? This will also remove their attendance, fee, result, leave and document records. This cannot be undone.`)) return;
    setError('');
    try {
      const res = await fetch(`/api/students/${s.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not delete the student.');
      setSuccess('Student deleted.');
      if (docStudent?.id === s.id) setDocStudent(null);
      await load(page, search);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the student.');
    }
  }

  async function pickImportFile(file: File | null) {
    setImportFile(file);
    setPreviewRows([]);
    setPreviewTotal(0);
    setImportResult(null);
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      setPreviewRows(rows.slice(0, 30));
      setPreviewTotal(rows.length);
    } catch {
      setError('Could not read this file. Please choose a valid Excel or CSV file.');
    }
  }

  async function uploadImport() {
    if (!importFile) return;
    setError('');
    setSuccess('');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const res = await fetch('/api/import', { method: 'POST', body: fd });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Import failed.');
      setImportResult({
        added: data.added,
        skipped: data.skipped,
        createdClasses: data.createdClasses || [],
        errors: data.errors || [],
      });
      setSuccess(`Import finished: ${data.added} added, ${data.skipped} skipped.`);
      await load(1, search);
      setPage(1);
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Import failed.');
    } finally {
      setUploading(false);
    }
  }

  const previewHeaders = previewRows.length > 0 ? Object.keys(previewRows[0]) : [];

  return (
    <div>
      <div className="topbar">
        <h2>Students ({total})</h2>
        <div className="btn-row" style={{ margin: 0 }}>
          <button type="button" className="btn btn-secondary" onClick={() => setShowImport((v) => !v)}>
            {showImport ? 'Close Import' : 'Import Students'}
          </button>
          <button type="button" className="btn" onClick={openAdd}>
            Add Student
          </button>
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      {success && <div className="success">{success}</div>}

      {showImport && (
        <div className="card">
          <h3>Bulk Import — Students</h3>
          <p className="muted">
            Upload an Excel (.xlsx) or CSV file with columns: Student Name, Father Name, Parent Name, Parent Phone,
            Class, Section, Roll No, Admission Date, Monthly Fee, Address. Up to 1000 students per file. Classes
            named in the file are created automatically.
          </p>
          <p>
            <a href="/api/import/sample">Download sample file</a>
          </p>
          <label className="label" htmlFor="import-file">
            Choose File
          </label>
          <input
            id="import-file"
            className="input"
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => pickImportFile(e.target.files?.[0] || null)}
          />
          {previewTotal > 0 && (
            <div style={{ marginTop: 12 }}>
              <p className="muted">
                Preview — first {previewRows.length} of {previewTotal} rows
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      {previewHeaders.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((r, i) => (
                      <tr key={i}>
                        {previewHeaders.map((h) => (
                          <td key={h}>{String(r[h] ?? '')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="btn-row">
                <button type="button" className="btn" disabled={uploading} onClick={uploadImport}>
                  {uploading ? 'Importing…' : `Upload and Import ${previewTotal} Students`}
                </button>
              </div>
            </div>
          )}
          {importResult && (
            <div style={{ marginTop: 12 }}>
              <h3>Import Report</h3>
              <p>
                <span className="badge badge-green">{importResult.added} added</span>{' '}
                <span className="badge badge-amber">{importResult.skipped} skipped</span>
              </p>
              {importResult.createdClasses.length > 0 && (
                <p className="muted">Classes created: {importResult.createdClasses.join(', ')}</p>
              )}
              {importResult.errors.length > 0 && (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importResult.errors.map((e, i) => (
                        <tr key={i}>
                          <td>{e.row}</td>
                          <td>{e.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setSearch(searchInput.trim());
        }}
      >
        <div className="form-row">
          <div>
            <input
              className="input"
              type="search"
              placeholder="Search by name, roll number or parent phone"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <div style={{ flex: '0 0 auto' }}>
            <button type="submit" className="btn btn-secondary">
              Search
            </button>
          </div>
        </div>
      </form>

      {showForm && (
        <div className="card" style={{ marginTop: 14 }}>
          <h3>{editing ? `Edit Student — ${editing.name}` : 'Add Student'}</h3>
          <form onSubmit={save}>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="st-name">Student Name *</label>
                <input id="st-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div>
                <label className="label" htmlFor="st-father">Father Name</label>
                <input id="st-father" className="input" value={form.father_name} onChange={(e) => setForm({ ...form, father_name: e.target.value })} />
              </div>
            </div>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="st-parent">Parent Name</label>
                <input id="st-parent" className="input" value={form.parent_name} onChange={(e) => setForm({ ...form, parent_name: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="st-phone">Parent Phone</label>
                <input id="st-phone" className="input" value={form.parent_phone} onChange={(e) => setForm({ ...form, parent_phone: e.target.value })} />
              </div>
            </div>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="st-class">Class</label>
                <select id="st-class" className="select" value={form.class_id} onChange={(e) => setForm({ ...form, class_id: e.target.value })}>
                  <option value="">— No class —</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {c.section}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="st-roll">Roll No</label>
                <input id="st-roll" className="input" value={form.roll_no} onChange={(e) => setForm({ ...form, roll_no: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="st-admission">Admission Date</label>
                <input id="st-admission" className="input" type="date" value={form.admission_date} onChange={(e) => setForm({ ...form, admission_date: e.target.value })} />
              </div>
            </div>
            <div className="form-row">
              <div>
                <label className="label" htmlFor="st-fee">Monthly Fee (Rs) — leave blank to use the class fee</label>
                <input id="st-fee" className="input" type="number" min="0" value={form.monthly_fee} onChange={(e) => setForm({ ...form, monthly_fee: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="st-status">Status</label>
                <select id="st-status" className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="st-address">Address</label>
              <textarea id="st-address" className="textarea" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
            <div className="btn-row">
              <button type="submit" className="btn" disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Update Student' : 'Add Student'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setShowForm(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <p className="muted">Loading students…</p>
      ) : students.length === 0 ? (
        <p className="muted">No students found.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Roll No</th>
                <th>Class</th>
                <th>Parent Phone</th>
                <th>Monthly Fee</th>
                <th>Fee Due</th>
                <th>Card Code</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{s.roll_no || '—'}</td>
                  <td>{s.class_name ? `${s.class_name} — ${s.class_section}` : '—'}</td>
                  <td>{s.parent_phone || '—'}</td>
                  <td>{formatPKR(s.monthly_fee)}</td>
                  <td>{s.fee_due > 0 ? <span className="badge badge-red">{formatPKR(s.fee_due)}</span> : <span className="badge badge-green">Clear</span>}</td>
                  <td>{s.card_code || '—'}</td>
                  <td>
                    <span className={s.status === 'active' ? 'badge badge-green' : 'badge badge-grey'}>
                      {s.status === 'active' ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    <div className="btn-row" style={{ margin: 0 }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(s)}>
                        Edit
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDocStudent(s)}>
                        Documents
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIdCardStudent(s)}>
                        ID Card
                      </button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => removeStudent(s)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="btn-row">
        <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span className="muted" style={{ alignSelf: 'center' }}>
          Page {page} of {pages} ({total} students)
        </span>
        <button type="button" className="btn btn-secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>

      {docStudent && (
        <div className="card" style={{ marginTop: 14 }}>
          <DocumentsTab user={user} ownerType="student" ownerId={docStudent.id} ownerName={docStudent.name} />
          <div className="btn-row">
            <button type="button" className="btn btn-secondary" onClick={() => setDocStudent(null)}>
              Close Documents
            </button>
          </div>
        </div>
      )}

      {idCardStudent && (
        <div className="modal-overlay" onClick={() => setIdCardStudent(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <IdCard
              student={{
                id: idCardStudent.id,
                name: idCardStudent.name,
                className: idCardStudent.class_name
                  ? `${idCardStudent.class_name} — ${idCardStudent.class_section}`
                  : '',
                rollNo: idCardStudent.roll_no,
                cardCode: idCardStudent.card_code,
                photoPath: idCardStudent.photo_path,
              }}
            />
            <div className="btn-row">
              <button type="button" className="btn btn-secondary" onClick={() => setIdCardStudent(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
