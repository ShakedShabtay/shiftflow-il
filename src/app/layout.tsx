import type { Metadata } from 'next';
import Link from 'next/link';
import { Calendar, Users, MapPin, Clock, Banknote } from 'lucide-react';
import './globals.css';

export const metadata: Metadata = {
  title: 'מערכת ניהול סידור עבודה ומשמרות',
  description: 'אוטומציה לסידור עבודה, אילוצים ושכר לעובדי שטח',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body className="bg-slate-50 text-slate-900 min-h-screen flex">
        <aside className="w-64 bg-slate-900 text-white flex flex-col shrink-0">
          <div className="p-6 border-b border-slate-800">
            <h1 className="text-xl font-bold tracking-tight">ShiftFlow IL</h1>
            <p className="text-xs text-slate-400 mt-1">ניהול מערכי שטח ומשמרות</p>
          </div>
          <nav className="flex-1 p-4 space-y-2">
            <Link
              href="/"
              className="flex items-center gap-3 px-4 py-3 rounded-lg hover:bg-slate-800 transition text-sm font-medium"
            >
              <Calendar className="w-5 h-5 text-blue-400" />
              לוח שיבוץ שבועי
            </Link>
            <Link
              href="/employees"
              className="flex items-center gap-3 px-4 py-3 rounded-lg hover:bg-slate-800 transition text-sm font-medium"
            >
              <Users className="w-5 h-5 text-emerald-400" />
              עובדים וכשירויות
            </Link>
            <Link
              href="/sites"
              className="flex items-center gap-3 px-4 py-3 rounded-lg hover:bg-slate-800 transition text-sm font-medium"
            >
              <MapPin className="w-5 h-5 text-amber-400" />
              אתרים ותבניות משמרת
            </Link>
            <Link
              href="/constraints"
              className="flex items-center gap-3 px-4 py-3 rounded-lg hover:bg-slate-800 transition text-sm font-medium"
            >
              <Clock className="w-5 h-5 text-purple-400" />
              אילוצים וזמינות
            </Link>
            <Link
              href="/payroll"
              className="flex items-center gap-3 px-4 py-3 rounded-lg hover:bg-slate-800 transition text-sm font-medium"
            >
              <Banknote className="w-5 h-5 text-teal-400" />
              דוחות שכר ונוכחות
            </Link>
          </nav>
        </aside>
        <main className="flex-1 p-6 overflow-x-auto">{children}</main>
      </body>
    </html>
  );
}

