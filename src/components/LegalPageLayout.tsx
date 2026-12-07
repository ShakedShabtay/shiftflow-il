import type { ReactNode } from 'react';
import Link from 'next/link';

export default function LegalPageLayout({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-12" dir="rtl">
      <div className="mx-auto max-w-4xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <Link href="/" className="text-lg font-black text-blue-800">
            ShiftFlow
          </Link>
          <nav aria-label="ניווט משפטי" className="flex gap-4 text-sm">
            <Link href="/terms" className="text-slate-700 underline hover:text-blue-700">
              תנאי שימוש
            </Link>
            <Link href="/privacy" className="text-slate-700 underline hover:text-blue-700">
              מדיניות פרטיות
            </Link>
          </nav>
        </header>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-9">
          <h1 className="mb-7 text-3xl font-black text-slate-950">{title}</h1>
          <div className="space-y-6 text-sm leading-7 text-slate-700">{children}</div>
          <p className="mt-8 border-t border-slate-200 pt-5 text-xs leading-6 text-slate-500">
            המידע בעמוד זה הוא נוסח כללי ואינו תחליף לייעוץ משפטי פרטני. מומלץ להתאים את המסמכים
            להסכמים ולתהליכי הארגון לפני שימוש מסחרי.
          </p>
        </article>

        <footer className="mt-6 flex flex-wrap justify-between gap-3 text-xs text-slate-500">
          <span>© ShiftFlow · ניהול משמרות ותפעול שטח</span>
          <Link href="/signup" className="underline hover:text-blue-700">
            פתיחת חשבון
          </Link>
        </footer>
      </div>
    </main>
  );
}
