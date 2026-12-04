'use client';

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import type { SessionUser } from '@/lib/auth';

interface ScannedStudent {
  id: number;
  name: string;
  className: string;
  rollNo: string;
  photoPath: string;
}

interface ScannedEntry {
  student: ScannedStudent;
  alreadyMarked: boolean;
  code: string;
  time: string;
}

interface Props {
  user: SessionUser;
  classId: number | null;
  date: string;
  onMarked: () => void;
}

function beep() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    gain.gain.value = 0.15;
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
    osc.onended = () => {
      ctx.close().catch(() => undefined);
    };
  } catch {
    // Audio is a nice-to-have; scanning works without it.
  }
}

export default function CardScan({ user: _user, classId, date, onMarked }: Props) {
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<ScannedEntry[]>([]);
  const [last, setLast] = useState<ScannedEntry | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef(0);
  const lastCodeRef = useRef('');
  const lastCodeAtRef = useRef(0);
  const busyRef = useRef(false);

  useEffect(
    () => () => {
      cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    },
    []
  );

  async function submitCode(raw: string) {
    const value = raw.trim();
    if (!value || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/attendance/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: value, classId, date }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Scan failed.');
      const entry: ScannedEntry = {
        student: data.student as ScannedStudent,
        alreadyMarked: Boolean(data.alreadyMarked),
        code: value,
        time: new Date().toLocaleTimeString('en-GB'),
      };
      setScanned((prev) => [entry, ...prev]);
      setLast(entry);
      beep();
      setMessage(
        entry.alreadyMarked
          ? `${entry.student.name} was already marked present for this date.`
          : `${entry.student.name} marked present.`
      );
      onMarked();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Scan failed.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function tick() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const found = jsQR(imageData.data, imageData.width, imageData.height);
        if (found?.data) {
          const now = Date.now();
          if (found.data !== lastCodeRef.current || now - lastCodeAtRef.current > 3000) {
            lastCodeRef.current = found.data;
            lastCodeAtRef.current = now;
            void submitCode(found.data);
          }
        }
      }
    }
    rafRef.current = requestAnimationFrame(tick);
  }

  async function startCamera() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setScanning(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          rafRef.current = requestAnimationFrame(tick);
        }
      });
    } catch {
      setError('Camera access was denied or is not available. You can still type or scan a card code below.');
    }
  }

  function stopCamera() {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  }

  if (!classId) return <p className="muted">Please select a class first.</p>;

  return (
    <div>
      <p className="muted">
        Point the camera at a student ID card QR code, or type the card code below. A USB barcode scanner also
        works — just scan into the code field and press Enter.
      </p>
      {error && <div className="error">{error}</div>}
      {message && <div className="success">{message}</div>}

      <div className="btn-row">
        {!scanning ? (
          <button type="button" className="btn" onClick={startCamera}>
            Start Camera Scanning
          </button>
        ) : (
          <button type="button" className="btn btn-secondary" onClick={stopCamera}>
            Stop Camera
          </button>
        )}
      </div>
      {scanning && (
        <div>
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%' }} />
          <canvas ref={canvasRef} hidden />
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitCode(code);
          setCode('');
        }}
      >
        <label className="label" htmlFor="card-code">
          Card Code
        </label>
        <input
          id="card-code"
          className="input"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="e.g. ACAD-00001"
          autoComplete="off"
          autoFocus
        />
        <div className="btn-row">
          <button type="submit" className="btn" disabled={busy || !code.trim()}>
            {busy ? 'Checking…' : 'Mark Present'}
          </button>
        </div>
      </form>

      {last && (
        <div className="card">
          <h3>Last Scanned</h3>
          {last.student.photoPath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/files/${last.student.photoPath}`} alt={`Photo of ${last.student.name}`} style={{ width: 90 }} />
          ) : null}
          <p>
            <strong>{last.student.name}</strong> — {last.student.className}, Roll No {last.student.rollNo}
            <br />
            <span className="muted">
              Code {last.code} · {last.time}
            </span>{' '}
            {last.alreadyMarked ? (
              <span className="badge badge-amber">Already Marked</span>
            ) : (
              <span className="badge badge-green">Marked Present</span>
            )}
          </p>
        </div>
      )}

      {scanned.length > 0 && (
        <div className="card">
          <h3>Scanned Today ({scanned.length})</h3>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Class</th>
                  <th>Roll No</th>
                  <th>Code</th>
                  <th>Time</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {scanned.map((s, i) => (
                  <tr key={`${s.code}-${i}`}>
                    <td>{s.student.name}</td>
                    <td>{s.student.className}</td>
                    <td>{s.student.rollNo}</td>
                    <td>{s.code}</td>
                    <td>{s.time}</td>
                    <td>
                      {s.alreadyMarked ? (
                        <span className="badge badge-amber">Already Marked</span>
                      ) : (
                        <span className="badge badge-green">Present</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
