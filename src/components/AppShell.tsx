'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Banknote, Calendar, Clock, LogOut, MapPin, Settings, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import TrialStatusBar from '@/components/TrialStatusBar';

export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  if (
    pathname === '/' ||
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/terms' ||
    pathname === '/privacy' ||
    pathname.startsWith('/checkin/')
  ) {
    return children;
  }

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
      <aside className="hidden w-64 shrink-0 bg-slate-900 text-white md:flex md:flex-col">
        <div className="border-b border-slate-800 p-6">
          <h1 className="text-xl font-bold tracking-tight">ShiftFlow IL</h1>
          <p className="mt-1 text-xs text-slate-400">ניהול מערכי שטח ומשמרות</p>
        </div>
        <nav className="flex-1 space-y-2 p-4">
          <Link
            href="/dashboard"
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
            href="/reports/payroll"
            className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition hover:bg-slate-800"
          >
            <Banknote className="h-5 w-5 text-teal-400" />
            דוחות ושכר
          </Link>
          <Link
            href="/settings"
            className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition hover:bg-slate-800"
          >
            <Settings className="h-5 w-5 text-slate-400" />
            הגדרות ארגון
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
      <nav
        aria-label="ניווט ראשי"
        className="fixed bottom-0 inset-x-0 z-50 flex items-center justify-around overflow-x-auto border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {[
          { href: '/dashboard', label: 'לוח', Icon: Calendar },
          { href: '/employees', label: 'עובדים', Icon: Users },
          { href: '/sites', label: 'אתרים', Icon: MapPin },
          { href: '/constraints', label: 'אילוצים', Icon: Clock },
          { href: '/reports/payroll', label: 'דוחות ושכר', Icon: Banknote },
          { href: '/settings', label: 'הגדרות', Icon: Settings },
        ].map(({ href, label, Icon }) => {
          const isActive = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={isActive ? 'page' : undefined}
              className={`relative z-10 shrink-0 min-w-[64px] flex flex-col items-center justify-center py-2 px-2 text-xs gap-1 font-medium ${
                isActive ? 'text-blue-700' : 'text-slate-500'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>
      <button
        type="button"
        onClick={() => void handleSignOut()}
        disabled={signingOut}
        className="fixed left-3 top-3 z-50 flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3 text-sm font-medium text-slate-700 shadow-sm backdrop-blur disabled:opacity-50 md:hidden"
      >
        <LogOut className="h-4 w-4" />
        {signingOut ? 'מתנתק…' : 'התנתק'}
      </button>
      {signOutError && (
        <p
          role="alert"
          className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] inset-x-4 z-40 rounded-lg bg-red-50 px-3 py-2 text-center text-xs text-red-700 md:hidden"
        >
          {signOutError}
        </p>
      )}
      <main className="flex-1 min-w-0 max-w-full overflow-x-auto p-6 pt-16 pb-24 md:p-6 md:pb-8">
        <TrialStatusBar />
        {children}
      </main>
    </div>
  );
}
