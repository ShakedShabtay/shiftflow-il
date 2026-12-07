'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';

interface OrganizationProfile {
  company_name: string;
  contact_phone: string;
  max_employees: number;
}

const EMPTY_PROFILE: OrganizationProfile = {
  company_name: '',
  contact_phone: '',
  max_employees: 10,
};

export default function SettingsPage() {
  const [profile, setProfile] = useState(EMPTY_PROFILE);
  const [userId, setUserId] = useState<string | null>(null);
  const [activeEmployees, setActiveEmployees] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      supabase.auth.getUser(),
      supabase.from('employees').select('id', { count: 'exact', head: true }).eq('is_active', true),
    ])
      .then(async ([userResult, employeeResult]) => {
        if (userResult.error) throw userResult.error;
        if (employeeResult.error) throw employeeResult.error;
        const user = userResult.data.user;
        if (!user) throw new Error('יש להתחבר כדי לטעון את הגדרות הארגון.');
        const { data, error: profileError } = await supabase
          .from('organization_profiles')
          .select('company_name, contact_phone, max_employees')
          .eq('owner_id', user.id)
          .maybeSingle();
        if (profileError) throw profileError;
        if (!active) return;
        setUserId(user.id);
        setActiveEmployees(employeeResult.count ?? 0);
        if (data) setProfile(data as OrganizationProfile);
      })
      .catch((cause: unknown) => {
        if (active) setError(`טעינת הגדרות הארגון נכשלה: ${cause instanceof Error ? cause.message : 'שגיאה לא צפויה.'}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!userId) {
      setError('לא נמצא משתמש מחובר לשמירת ההגדרות.');
      return;
    }
    setSaving(true);
    setMessage(null);
    setError(null);
    const { error: saveError } = await supabase.from('organization_profiles').upsert({
      owner_id: userId,
      company_name: profile.company_name.trim(),
      contact_phone: profile.contact_phone.trim(),
    });
    setSaving(false);
    if (saveError) {
      setError(`שמירת הגדרות הארגון נכשלה: ${saveError.message}`);
      return;
    }
    setMessage('פרטי הארגון נשמרו בהצלחה.');
  };

  const quota = profile.max_employees > 0 ? profile.max_employees : 0;
  const remaining = Math.max(0, quota - activeEmployees);

  return (
    <section className="mx-auto max-w-3xl space-y-6" dir="rtl">
      <header>
        <h1 className="text-3xl font-bold">הגדרות ארגון</h1>
        <p className="mt-2 text-sm text-slate-500">פרטי החברה ומכסת העובדים בחשבון.</p>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {message && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}

      <form onSubmit={save} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
        <label className="block text-sm font-medium">
          שם החברה
          <input value={profile.company_name} onChange={(event) => setProfile((current) => ({ ...current, company_name: event.target.value }))} maxLength={200} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        <label className="block text-sm font-medium">
          טלפון ליצירת קשר
          <input type="tel" value={profile.contact_phone} onChange={(event) => setProfile((current) => ({ ...current, contact_phone: event.target.value }))} maxLength={40} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" />
        </label>

        <section className="rounded-lg border border-blue-100 bg-blue-50 p-4">
          <h2 className="font-semibold">מכסת עובדים פעילים</h2>
          {loading ? (
            <p className="mt-1 text-sm text-slate-600">טוען מכסה…</p>
          ) : (
            <p className="mt-1 text-sm text-slate-700">
              {activeEmployees} מתוך {quota} עובדים פעילים · {remaining} מקומות פנויים
            </p>
          )}
        </section>

        <button type="submit" disabled={saving || loading} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
          {saving ? 'שומר…' : 'שמור הגדרות'}
        </button>
      </form>

      <div className="flex flex-wrap gap-3 text-sm">
        <Link href="/onboarding" className="rounded-lg bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800">
          אשף הקמה מהירה · 3 דקות
        </Link>
        <Link href="/sites" className="text-blue-700 underline">ניהול אתרים</Link>
        <Link href="/employees" className="text-blue-700 underline">ניהול עובדים</Link>
      </div>
    </section>
  );
}
