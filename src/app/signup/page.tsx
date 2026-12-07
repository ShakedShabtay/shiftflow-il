'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationRequired, setConfirmationRequired] = useState(false);

  useEffect(() => {
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active && session?.user) {
        router.replace('/onboarding');
      }
    });
    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) {
        console.error('Failed to check current signup session:', sessionError);
        return;
      }
      if (active && data.session) router.replace('/onboarding');
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [router]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const { data, error: signupError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/signup`,
        },
      });
      if (signupError) {
        setError('פתיחת החשבון נכשלה. בדקו את כתובת האימייל והסיסמה ונסו שוב.');
        return;
      }
      if (data.session) {
        router.replace('/onboarding');
        router.refresh();
        return;
      }
      setConfirmationRequired(true);
    } catch (cause) {
      console.error('Failed to create a ShiftFlow account:', cause);
      setError('לא ניתן להתחבר לשירות ההרשמה כרגע. נסו שוב בעוד רגע.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10" dir="rtl">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-black text-slate-950">פותחים חשבון ShiftFlow</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">מתחילים ניסיון חינם ומקימים את העסק והצוות בשלושה שלבים.</p>
        </div>

        {confirmationRequired ? (
          <div role="status" className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm leading-6 text-emerald-900">
            <p className="font-bold">כמעט שם — שלחנו קישור אימות לאימייל שלך.</p>
            <p>אחרי האימות, חזרו לכאן כדי להמשיך לאשף ההקמה.</p>
            <Link href="/login" className="inline-flex items-center gap-2 font-semibold underline">
              מעבר להתחברות <ArrowLeft className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block text-sm font-medium text-slate-700">
              כתובת אימייל
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                maxLength={254}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-left font-normal"
                dir="ltr"
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              סיסמה (לפחות 8 תווים)
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={8}
                maxLength={128}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-left font-normal"
                dir="ltr"
              />
            </label>
            {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={submitting} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-3 font-bold text-white transition hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60">
              {submitting ? 'יוצר חשבון…' : 'המשך להקמת העסק'}
              {!submitting && <ArrowLeft className="h-4 w-4" />}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-slate-600">
          כבר יש לך חשבון? <Link href="/login" className="font-semibold text-blue-700 underline">כניסה למערכת</Link>
        </p>
        <nav aria-label="מידע משפטי" className="mt-5 flex justify-center gap-4 text-xs text-slate-500">
          <Link href="/terms" className="underline hover:text-blue-700">תנאי שימוש</Link>
          <Link href="/privacy" className="underline hover:text-blue-700">מדיניות פרטיות</Link>
        </nav>
      </section>
    </main>
  );
}
