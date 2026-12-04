'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SessionUser } from '@/lib/auth';
import DocumentsTab from './DocumentsTab';

export default function SettingsTab({ user }: { user: SessionUser }) {
  const [form, setForm] = useState({
    academy_name: '',
    address: '',
    phone: '',
    llm_api_key: '',
  });
  const [keySet, setKeySet] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/settings');
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load settings.');
      setForm({
        academy_name: data.settings.academy_name || '',
        address: data.settings.address || '',
        phone: data.settings.phone || '',
        llm_api_key: data.settings.llm_api_key || '',
      });
      setKeySet(!!data.settings.llm_key_set);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          academy_name: form.academy_name.trim(),
          address: form.address.trim(),
          phone: form.phone.trim(),
          llm_api_key: form.llm_api_key.trim(),
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not save settings.');
      setSuccess('Settings saved successfully.');
      setKeySet(!!data.settings.llm_key_set);
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  }

  if (user.role !== 'admin') {
    return <p className="muted">Only an administrator can change these settings.</p>;
  }

  return (
    <div>
      <h2>Settings</h2>
      {error && <div className="error">{error}</div>}
      {success && <div className="success">{success}</div>}

      {loading ? (
        <p className="muted">Loading settings…</p>
      ) : (
        <div className="card">
          <h3>Academy Profile</h3>
          <form onSubmit={save}>
            <div>
              <label className="label" htmlFor="set-name">Academy Name *</label>
              <input
                id="set-name"
                className="input"
                value={form.academy_name}
                onChange={(e) => setForm({ ...form, academy_name: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="set-address">Address</label>
              <textarea
                id="set-address"
                className="textarea"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="set-phone">Phone</label>
              <input
                id="set-phone"
                className="input"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="set-key">AI Assistant API Key</label>
              <input
                id="set-key"
                className="input"
                type="password"
                autoComplete="off"
                placeholder={keySet ? 'A key is saved — enter a new key to replace it' : 'Enter the API key'}
                value={form.llm_api_key}
                onChange={(e) => setForm({ ...form, llm_api_key: e.target.value })}
              />
              <p className="muted">
                {keySet
                  ? 'An API key is currently saved. Leave the field as it is to keep it, or enter a new key to replace it.'
                  : 'No API key is saved yet.'}
              </p>
            </div>
            <div className="btn-row">
              <button type="submit" className="btn" disabled={saving}>
                {saving ? 'Saving…' : 'Save Settings'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <DocumentsTab user={user} ownerType="admin" ownerId={1} ownerName="Academy" />
      </div>
    </div>
  );
}
