import type { Metadata } from 'next';
import AppShell from '@/components/AppShell';
import AuthGuard from '@/components/AuthGuard';
import './globals.css';

export const metadata: Metadata = {
  title: 'מערכת ניהול סידור עבודה ומשמרות',
  description: 'אוטומציה לסידור עבודה, אילוצים ושכר לעובדי שטח',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body className="bg-slate-50 text-slate-900 min-h-screen">
        <AuthGuard>
          <AppShell>{children}</AppShell>
        </AuthGuard>
      </body>
    </html>
  );
}

