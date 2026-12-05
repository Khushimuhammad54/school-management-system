'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';

export const CHECKLISTS: Record<string, string[]> = {
  student: [
    'B-Form/CNIC',
    'Birth Certificate',
    'Admission Form',
    'Previous School Certificate / Last Result Card',
    'Passport Photo',
  ],
  teacher: ['CNIC', 'CV/Resume', 'Degree Certificate', 'Experience Letter', 'Passport Photo'],
  admin: ['CNIC', 'Appointment/Ownership Document', 'Academy Registration Certificate', 'Passport Photo'],
};

export type OwnerType = 'student' | 'teacher' | 'admin';

interface DocRow {
  id: number;
  doc_type: string;
  file_name: string;
  mime: string;
  size: number;
  path: string;
  uploaded_at: string;
}

interface ChecklistItem {
  type: string;
  present: boolean;
}

function formatSize(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function DocumentsTab({
  user,
  ownerType,
  ownerId,
  ownerName,
  readOnly = false,
}: {
  user: SessionUser;
  ownerType: OwnerType;
  ownerId: number;
  ownerName: string;
  /** When true (admin view-as mode) the upload form and Delete buttons are hidden. */
  readOnly?: boolean;
}) {
  const [docs, setDocs] = useState<DocRow[]>([]);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [docType, setDocType] = useState(CHECKLISTS[ownerType]?.[0] || '');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/documents?ownerType=${ownerType}&ownerId=${ownerId}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load documents.');
      setDocs(data.documents || []);
      setChecklist(data.checklist || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load documents.');
    } finally {
      setLoading(false);
    }
  }, [ownerType, ownerId]);

  useEffect(() => {
    load();
  }, [load]);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Please choose a file to upload.');
      return;
    }
    setError('');
    setSuccess('');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('ownerType', ownerType);
      fd.append('ownerId', String(ownerId));
      fd.append('docType', docType);
      fd.append('file', file);
      const res = await fetch('/api/documents', { method: 'POST', body: fd });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Upload failed.');
      setSuccess('Document uploaded successfully.');
      setFile(null);
      const input = document.getElementById(`doc-file-${ownerType}-${ownerId}`) as HTMLInputElement | null;
      if (input) input.value = '';
      await load();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function removeDoc(id: number, name: string) {
    if (!window.confirm(`Delete the document "${name}"? This cannot be undone.`)) return;
    setError('');
    try {
      const res = await fetch(`/api/documents?id=${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not delete the document.');
      setSuccess('Document deleted.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the document.');
    }
  }

  const types = CHECKLISTS[ownerType] || [];

  return (
    <div>
      <h3>Documents — {ownerName}</h3>
      {error && <div className="error">{error}</div>}
      {success && <div className="success">{success}</div>}

      <p className="muted">Required documents</p>
      <div className="btn-row">
        {checklist.map((item) => (
          <span key={item.type} className={item.present ? 'badge badge-green' : 'badge badge-grey'}>
            {item.type} — {item.present ? 'Uploaded' : 'Missing'}
          </span>
        ))}
      </div>

      {!readOnly && (
        <form onSubmit={upload}>
          <div className="form-row">
            <div>
              <label className="label" htmlFor={`doc-type-${ownerType}-${ownerId}`}>
                Document Type
              </label>
              <select
                id={`doc-type-${ownerType}-${ownerId}`}
                className="select"
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
              >
                {types.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor={`doc-file-${ownerType}-${ownerId}`}>
                File (PDF or photo, up to 8MB)
              </label>
              <input
                id={`doc-file-${ownerType}-${ownerId}`}
                className="input"
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </div>
          </div>
          <div className="btn-row">
            <button type="submit" className="btn" disabled={uploading || !file}>
              {uploading ? 'Uploading…' : 'Upload Document'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="muted">Loading documents…</p>
      ) : docs.length === 0 ? (
        <p className="muted">No documents uploaded yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Document Type</th>
                <th>File</th>
                <th>Size</th>
                <th>Uploaded</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td>{d.doc_type}</td>
                  <td>{d.file_name}</td>
                  <td>{formatSize(d.size)}</td>
                  <td>{d.uploaded_at ? d.uploaded_at.slice(0, 10) : '—'}</td>
                  <td>
                    <div className="btn-row" style={{ margin: 0 }}>
                      <a
                        className="btn btn-secondary btn-sm"
                        href={`/api/files/${d.path}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View
                      </a>
                      {!readOnly && (
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => removeDoc(d.id, d.file_name)}>
                          Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
