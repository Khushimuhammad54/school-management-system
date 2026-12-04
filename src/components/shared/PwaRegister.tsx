'use client';

import { useEffect, useState } from 'react';

/** Registers the service worker (production only) and shows an
 *  "Install App" button when the browser offers installation. */
export default function PwaRegister() {
  const [installEvt, setInstallEvt] = useState<Event | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    if (window.matchMedia('(display-mode: standalone)').matches) setInstalled(true);
    const onBefore = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallEvt(null);
    };
    window.addEventListener('beforeinstallprompt', onBefore);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBefore);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed || !installEvt) return null;

  return (
    <button
      className="install-btn"
      onClick={async () => {
        const evt = installEvt as unknown as { prompt: () => Promise<void> };
        await evt.prompt();
        setInstallEvt(null);
      }}
    >
      Install App
    </button>
  );
}
