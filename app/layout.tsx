import './globals.css';
import type { Metadata, Viewport } from 'next';
import PwaRegister from '@/components/shared/PwaRegister';

export const metadata: Metadata = {
  title: 'School Management System',
  description: 'Manage students, teachers, fees, attendance, exams, results and SMS alerts for your school or academy.',
  manifest: '/manifest.json',
  icons: { icon: '/icons/icon-192.png', apple: '/icons/icon-192.png' },
  appleWebApp: { capable: true, title: 'SchoolMS', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#1d4ed8',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
