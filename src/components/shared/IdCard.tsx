'use client';

import { useEffect, useState } from 'react';
import { qrDataUrl } from '@/lib/qr';

export interface IdCardStudent {
  id: number;
  name: string;
  className: string;
  rollNo: string;
  cardCode: string;
  photoPath: string;
}

export default function IdCard({ student }: { student: IdCardStudent }) {
  const [academyName, setAcademyName] = useState('My Academy');
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/settings')
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const name = d?.settings?.academy_name || d?.academy_name || d?.settings?.academyName || '';
        if (name) setAcademyName(String(name));
      })
      .catch(() => undefined);
    qrDataUrl(student.cardCode || `ACAD-${student.id}`)
      .then((url) => {
        if (!cancelled) setQr(url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [student.cardCode, student.id]);

  const photoUrl = student.photoPath ? `/api/files/${student.photoPath}` : '';

  async function downloadPng() {
    setError('');
    setDownloading(true);
    try {
      const W = 640;
      const H = 400;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is not available in this browser.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, W, 86);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(academyName, 24, 40);
      ctx.font = '16px system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText('Student Identity Card', 24, 66);
      const px = 24;
      const py = 110;
      const pw = 150;
      const ph = 180;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.strokeRect(px, py, pw, ph);
      let photoDrawn = false;
      if (photoUrl) {
        try {
          const img = new Image();
          img.src = photoUrl;
          await img.decode();
          const scale = Math.max(pw / img.width, ph / img.height);
          const dw = img.width * scale;
          const dh = img.height * scale;
          ctx.save();
          ctx.beginPath();
          ctx.rect(px, py, pw, ph);
          ctx.clip();
          ctx.drawImage(img, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh);
          ctx.restore();
          photoDrawn = true;
        } catch {
          photoDrawn = false;
        }
      }
      if (!photoDrawn) {
        ctx.fillStyle = '#dbeafe';
        ctx.fillRect(px, py, pw, ph);
        ctx.fillStyle = '#1d4ed8';
        ctx.font = 'bold 56px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(student.name.trim().charAt(0).toUpperCase() || '?', px + pw / 2, py + ph / 2 + 20);
        ctx.textAlign = 'left';
      }
      const tx = 200;
      ctx.fillStyle = '#1a2333';
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.fillText(student.name, tx, 150);
      ctx.font = '19px system-ui, sans-serif';
      ctx.fillStyle = '#475569';
      ctx.fillText(`Class: ${student.className}`, tx, 188);
      ctx.fillText(`Roll No: ${student.rollNo}`, tx, 218);
      ctx.fillText(`Card No: ${student.cardCode}`, tx, 248);
      ctx.fillStyle = '#64748b';
      ctx.font = '15px system-ui, sans-serif';
      ctx.fillText('Please carry this card at all times.', tx, 286);
      if (qr) {
        const qrImg = new Image();
        qrImg.src = qr;
        await qrImg.decode();
        ctx.drawImage(qrImg, W - 168, 110, 144, 144);
        ctx.fillStyle = '#64748b';
        ctx.font = '14px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Scan to verify', W - 96, 272);
        ctx.textAlign = 'left';
      }
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(0, H - 26, W, 26);
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `id-card-${student.cardCode || student.id}.png`;
      link.click();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not generate the PNG. Please try again.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="card">
      <div className="topbar">
        <h3>Student ID Card</h3>
        <button type="button" className="btn btn-sm" onClick={downloadPng} disabled={downloading}>
          {downloading ? 'Preparing…' : 'Download PNG'}
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      <h2>{academyName}</h2>
      <p className="muted">Student Identity Card</p>
      <hr className="hr" />
      <div className="grid2">
        <div>
          {photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt={`Photo of ${student.name}`} style={{ width: 120 }} />
          ) : (
            <p className="muted">No photo on file.</p>
          )}
          <h3>{student.name}</h3>
          <p className="muted">
            Class: {student.className}
            <br />
            Roll No: {student.rollNo}
            <br />
            Card No: {student.cardCode}
          </p>
          <p className="muted">Please carry this card at all times.</p>
        </div>
        <div>
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt={`QR code for card ${student.cardCode}`} style={{ width: 120 }} />
          ) : (
            <p className="muted">Generating QR code…</p>
          )}
          <p className="muted">Scan to verify</p>
        </div>
      </div>
    </div>
  );
}
