import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import AppShell from '@/components/AppShell';
import AuthGuard from '@/components/AuthGuard';
import './globals.css';

export const metadata: Metadata = {
  title: 'ShiftFlow — תפעול שטח, משמרות ושכר',
  description: 'איסוף אילוצים בוואטסאפ, סידור משמרות, נוכחות GPS ודוחות שכר לצוותי שטח.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'ShiftFlow IL',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f172a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body className="bg-slate-50 text-slate-900 min-h-screen overflow-x-clip">
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center text-sm text-slate-500" role="status">
              טוען מערכת…
            </div>
          }
        >
          <AuthGuard>
            <AppShell>{children}</AppShell>
          </AuthGuard>
        </Suspense>
      </body>
    </html>
  );
}

