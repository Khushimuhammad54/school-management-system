'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SessionUser } from '@/lib/auth';

interface TeacherStudent {
  id: number;
  name: string;
  classId: number | null;
  className: string;
  rollNo: string;
  photoPath: string;
}

interface Props {
  user: SessionUser;
  classId: number | null;
  date: string;
  onMarked: () => void;
}

export default function PhotoCheckin({ user: _user, classId, date, onMarked }: Props) {
  const [students, setStudents] = useState<TeacherStudent[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [captured, setCaptured] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/teacher');
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load students.');
      const list = (data.students as TeacherStudent[]).filter((s) => s.classId === classId);
      setStudents(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load students.');
    } finally {
      setLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    if (classId) loadStudents();
    else setLoading(false);
  }, [classId, loadStudents]);

  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    },
    []
  );

  const selected = students.find((s) => s.id === selectedId) ?? null;

  async function startCamera() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      streamRef.current = stream;
      setCameraOn(true);
      // Attach once the video element is rendered.
      requestAnimationFrame(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      });
    } catch {
      setError('Camera access was denied or is not available. Please allow camera access and try again.');
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOn(false);
  }

  function capturePhoto() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setCaptured(canvas.toDataURL('image/jpeg', 0.85));
    stopCamera();
  }

  async function confirmCheckin() {
    if (!selected || !captured) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const blob = await (await fetch(captured)).blob();
      const form = new FormData();
      form.append('studentId', String(selected.id));
      if (classId) form.append('classId', String(classId));
      form.append('date', date);
      form.append('photo', blob, 'checkin.jpg');
      const res = await fetch('/api/attendance/photo', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Check-in failed.');
      setMessage(
        data.alreadyMarked
          ? `${selected.name} was already marked present for this date.`
          : `${selected.name} has been checked in as present.`
      );
      setCaptured('');
      setSelectedId(null);
      onMarked();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check-in failed.');
    } finally {
      setSaving(false);
    }
  }

  if (!classId) return <p className="muted">Please select a class first.</p>;
  if (loading) return <p className="muted">Loading students…</p>;

  return (
    <div>
      <p className="muted">
        Teacher-verified photo check-in — this is not automatic face recognition. The teacher compares the
        captured photo with the enrolled photo and confirms the check-in manually.
      </p>
      {error && <div className="error">{error}</div>}
      {message && <div className="success">{message}</div>}

      <label className="label" htmlFor="photo-student">
        Student
      </label>
      <select
        id="photo-student"
        className="select"
        value={selectedId ?? ''}
        onChange={(e) => {
          setSelectedId(e.target.value ? Number(e.target.value) : null);
          setCaptured('');
        }}
      >
        <option value="">Select a student</option>
        {students.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} — Roll No {s.rollNo}
          </option>
        ))}
      </select>

      {selected && (
        <div className="card">
          <h3>Enrolled Photo — {selected.name}</h3>
          {selected.photoPath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/files/${selected.photoPath}`} alt={`Enrolled photo of ${selected.name}`} style={{ width: 180 }} />
          ) : (
            <p className="muted">No enrolled photo on file for this student. Please add a photo to the student profile first.</p>
          )}
        </div>
      )}

      {selected && (
        <div className="card">
          <h3>Capture Photo</h3>
          {!cameraOn && !captured && (
            <button type="button" className="btn" onClick={startCamera}>
              Open Camera
            </button>
          )}
          {cameraOn && (
            <div>
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%' }} />
              <div className="btn-row">
                <button type="button" className="btn" onClick={capturePhoto}>
                  Capture Photo
                </button>
                <button type="button" className="btn btn-secondary" onClick={stopCamera}>
                  Close Camera
                </button>
              </div>
            </div>
          )}
          {captured && (
            <div>
              <div className="grid2">
                <div>
                  <h3>Enrolled Photo</h3>
                  {selected.photoPath ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/files/${selected.photoPath}`} alt={`Enrolled photo of ${selected.name}`} style={{ width: '100%' }} />
                  ) : (
                    <p className="muted">No enrolled photo on file.</p>
                  )}
                </div>
                <div>
                  <h3>Captured Photo</h3>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={captured} alt={`Captured photo of ${selected.name}`} style={{ width: '100%' }} />
                </div>
              </div>
              <p className="muted">
                Please compare both photos carefully. Confirm only if the captured photo matches the enrolled
                photo. This is a manual teacher verification, not automatic face recognition.
              </p>
              <div className="btn-row">
                <button type="button" className="btn btn-green" onClick={confirmCheckin} disabled={saving}>
                  {saving ? 'Saving…' : 'Confirm Check-in'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setCaptured('');
                    startCamera();
                  }}
                >
                  Retake Photo
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
