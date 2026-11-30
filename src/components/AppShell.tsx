'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Banknote, Calendar, Clock, LogOut, MapPin, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';

export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  if (pathname === '/login') return children;

  const handleSignOut = async () => {
    setSigningOut(true);
    setSignOutError(null);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      router.replace('/login');
      router.refresh();
    } catch {
      setSignOutError('ההתנתקות נכשלה. נסה שוב.');
      setSigningOut(false);
    }
  };

  return (
    <div className="flex min-h-screen" dir="rtl">
      <aside className="w-64 shrink-0 bg-slate-900 text-white flex flex-col">
        <div className="border-b border-slate-800 p-6">
          <h1 className="text-xl font-bold tracking-tight">ShiftFlow IL</h1>
          <p className="mt-1 text-xs text-slate-400">ניהול מערכי שטח ומשמרות</p>
        </div>
        <nav className="flex-1 space-y-2 p-4">
          <Link
            href="/"
            className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition hover:bg-slate-800"
          >
            <Calendar className="h-5 w-5 text-blue-400" />
            לוח שיבוץ שבועי
          </Link>
          <Link
            href="/employees"
            className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition hover:bg-slate-800"
          >
            <Users className="h-5 w-5 text-emerald-400" />
            עובדים וכשירויות
          </Link>
          <Link
            href="/sites"
            className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition hover:bg-slate-800"
          >
            <MapPin className="h-5 w-5 text-amber-400" />
            אתרים ותבניות משמרת
          </Link>
          <Link
            href="/constraints"
            className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition hover:bg-slate-800"
          >
            <Clock className="h-5 w-5 text-purple-400" />
            אילוצים וזמינות
          </Link>
          <Link
            href="/payroll"
            className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition hover:bg-slate-800"
          >
            <Banknote className="h-5 w-5 text-teal-400" />
            דוחות שכר ונוכחות
          </Link>
        </nav>
        <div className="border-t border-slate-800 p-4">
          {signOutError && (
            <p role="alert" className="mb-2 text-xs text-red-300">
              {signOutError}
            </p>
          )}
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={signingOut}
            className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            <LogOut className="h-5 w-5" />
            {signingOut ? 'מתנתק…' : 'התנתק'}
          </button>
        </div>
      </aside>
      <main className="flex-1 overflow-x-auto p-6">{children}</main>
    </div>
  );
}
