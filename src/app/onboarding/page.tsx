'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, MapPin, Send, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface ParsedEmployee {
  line: number;
  name: string;
  phone: string;
  hourlyRate: number | null;
  errors: string[];
}

interface Completion {
  employeeCount: number;
  invited: number;
  warning: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.startsWith('972') ? `0${digits.slice(3)}` : digits;
}

function parseEmployees(value: string): ParsedEmployee[] {
  const lines = value.split(/\r?\n/);
  const parsed: ParsedEmployee[] = [];

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const fields = (trimmed.includes('\t') ? trimmed.split('\t') : trimmed.split(/[,;|]/))
      .map((field) => field.trim());
    if (
      index === 0 &&
      fields.some((field) => /שם|name/i.test(field)) &&
      fields.some((field) => /טלפון|phone/i.test(field))
    ) {
      return;
    }

    const name = fields[0] ?? '';
    const phone = fields[1] ?? '';
    const rawRate = fields.slice(2).join('').replace(/₪|ש"ח|שח|\s/g, '');
    const errors: string[] = [];
    const digits = phone.replace(/\D/g, '');
    if (!name) errors.push('חסר שם');
    if (digits.length < 9 || digits.length > 15) errors.push('מספר טלפון לא תקין');

    let hourlyRate: number | null = null;
    if (rawRate) {
      const parsedRate = Number(rawRate);
      if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 100_000) {
        errors.push('שכר שעתי לא תקין');
      } else {
        hourlyRate = parsedRate;
      }
    }
    parsed.push({ line: index + 1, name, phone, hourlyRate, errors });
  });

  const seenPhones = new Set<string>();
  for (const employee of parsed) {
    if (!employee.phone || employee.errors.some((error) => error === 'מספר טלפון לא תקין')) {
      continue;
    }
    const key = normalizePhone(employee.phone);
    if (seenPhones.has(key)) employee.errors.push('מספר טלפון כפול');
    seenPhones.add(key);
  }
  return parsed;
}

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [companyName, setCompanyName] = useState('');
  const [siteName, setSiteName] = useState('');
  const [address, setAddress] = useState('');
  const [radius, setRadius] = useState('150');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [employeesText, setEmployeesText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [locationMessage, setLocationMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completion, setCompletion] = useState<Completion | null>(null);
  const employees = useMemo(() => parseEmployees(employeesText), [employeesText]);
  const validEmployees = employees.filter((employee) => employee.errors.length === 0);

  useEffect(() => {
    if (!completion) return;
    const timer = window.setTimeout(() => router.replace('/dashboard'), 5000);
    return () => window.clearTimeout(timer);
  }, [completion, router]);

  const captureLocation = () => {
    setLocationMessage(null);
    if (!navigator.geolocation) {
      setLocationMessage('המכשיר אינו תומך בקבלת מיקום GPS.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLatitude(String(coords.latitude));
        setLongitude(String(coords.longitude));
        setLocationMessage('מיקום האתר נקלט.');
      },
      (cause) => setLocationMessage(`קבלת מיקום נכשלה: ${cause.message}`),
      { enableHighAccuracy: true, timeout: 15_000 }
    );
  };

  const goToStepTwo = () => {
    setError(null);
    const radiusValue = Number(radius);
    const hasCoordinates = latitude.trim() !== '' && longitude.trim() !== '';
    const hasPartialCoordinates = (latitude.trim() === '') !== (longitude.trim() === '');
    if (!companyName.trim() || !siteName.trim() || !address.trim()) {
      setError('יש למלא שם עסק, שם אתר וכתובת.');
      return;
    }
    if (!Number.isInteger(radiusValue) || radiusValue < 1 || radiusValue > 50_000) {
      setError('יש להזין רדיוס GPS של 1 עד 50,000 מטרים.');
      return;
    }
    if (hasPartialCoordinates) {
      setError('יש להזין גם קו רוחב וגם קו אורך, או להשאיר את שניהם ריקים.');
      return;
    }
    if (hasCoordinates) {
      const lat = Number(latitude);
      const lng = Number(longitude);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        setError('קווי הרוחב והאורך אינם תקינים.');
        return;
      }
    }
    setStep(2);
  };

  const goToReview = () => {
    setError(null);
    if (employees.length === 0) {
      setError('יש להדביק לפחות עובד אחד בפורמט שם מלא, טלפון ושכר שעתי אופציונלי.');
      return;
    }
    const invalidCount = employees.length - validEmployees.length;
    if (invalidCount > 0) {
      setError(`יש לתקן ${invalidCount} שורות לא תקינות לפני שממשיכים.`);
      return;
    }
    setStep(3);
  };

  const completeSetup = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) throw new Error('יש להתחבר למערכת לפני השלמת ההקמה.');

      const response = await fetch('/api/onboarding/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          companyName: companyName.trim(),
          site: {
            name: siteName.trim(),
            address: address.trim(),
            geofenceRadiusMeters: Number(radius),
            latitude: latitude.trim() ? Number(latitude) : null,
            longitude: longitude.trim() ? Number(longitude) : null,
          },
          employees: validEmployees.map((employee) => ({
            full_name: employee.name,
            phone: employee.phone,
            hourly_rate: employee.hourlyRate ?? 0,
          })),
        }),
      });
      let result: unknown;
      try {
        result = await response.json();
      } catch (cause) {
        console.error('Onboarding API returned a non-JSON response:', cause);
        throw new Error(
          response.ok
            ? 'תשובת שרת לא תקינה.'
            : `השרת החזיר שגיאה ${response.status} ללא פירוט.`
        );
      }
      if (!isRecord(result)) throw new Error('תשובת שרת לא תקינה.');
      if (result.saved === true && result.success !== true) {
        setCompletion({
          employeeCount: typeof result.employeeCount === 'number' ? result.employeeCount : validEmployees.length,
          invited: 0,
          warning:
            typeof result.error === 'string'
              ? result.error
              : 'ההקמה נשמרה אך שליחת ההודעות נכשלה.',
        });
        return;
      }
      if (!response.ok || result.success !== true) {
        throw new Error(typeof result.error === 'string' ? result.error : 'שמירת ההקמה נכשלה.');
      }
      setCompletion({
        employeeCount: typeof result.employeeCount === 'number' ? result.employeeCount : validEmployees.length,
        invited: typeof result.invited === 'number' ? result.invited : 0,
        warning: typeof result.warning === 'string' ? result.warning : null,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'אירעה שגיאה לא צפויה.');
    } finally {
      setSubmitting(false);
    }
  };

  if (completion) {
    return (
      <section className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8" dir="rtl">
        <div className={`flex h-14 w-14 items-center justify-center rounded-full ${completion.warning ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
          <CheckCircle2 className="h-8 w-8" />
        </div>
        <h1 className="text-2xl font-bold text-slate-950">
          {completion.warning ? 'ההקמה נשמרה' : 'העסק מוכן לעבודה!'}
        </h1>
        <p className="text-slate-700">
          האתר הראשון ו-{completion.employeeCount} עובדים נשמרו במערכת.
          {!completion.warning && ` הודעות פתיחה מתוזמנות לשליחה ברקע ל-${completion.invited} עובדים.`}
        </p>
        {completion.warning && (
          <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {completion.warning} העובדים נשמרו, אך לא קיבלו הודעת פתיחה.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => router.push('/dashboard')} className="rounded-lg bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800">
            מעבר ללוח השיבוצים
          </button>
          <Link href="/employees" className="rounded-lg border border-slate-300 px-4 py-2.5 font-semibold text-slate-700 hover:bg-slate-50">
            ניהול העובדים
          </Link>
        </div>
        <p className="text-sm text-slate-500">מעבירים אותך ללוח השיבוצים בעוד כמה שניות.</p>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl space-y-6" dir="rtl">
      <header className="space-y-2">
        <p className="text-sm font-semibold text-blue-700">ShiftFlow · מתחילים לעבוד</p>
        <h1 className="text-3xl font-bold text-slate-950">הקמה מהירה ב-3 דקות</h1>
        <p className="text-sm text-slate-600">נקים עסק ואתר ראשון, נייבא את הצוות ונשלח לו הודעת פתיחה.</p>
      </header>

      <ol aria-label="שלבי ההקמה" className="grid grid-cols-3 gap-2">
        {[
          { number: 1, label: 'עסק ואתר', Icon: Building2 },
          { number: 2, label: 'ייבוא צוות', Icon: Users },
          { number: 3, label: 'שיגור והזמנה', Icon: Send },
        ].map(({ number, label, Icon }) => (
          <li key={number} aria-current={step === number ? 'step' : undefined} className={`rounded-xl border p-3 text-center text-xs font-semibold sm:text-sm ${step === number ? 'border-blue-600 bg-blue-50 text-blue-800' : step > number ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-500'}`}>
            <Icon className="mx-auto mb-1 h-5 w-5" />
            {number}. {label}
          </li>
        ))}
      </ol>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {step === 1 && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="text-xl font-bold">פרטי העסק והאתר הראשון</h2>
          <label className="block text-sm font-medium">
            שם העסק
            <input value={companyName} onChange={(event) => setCompanyName(event.target.value)} maxLength={200} required className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5" />
          </label>
          <label className="block text-sm font-medium">
            שם האתר הראשון
            <input value={siteName} onChange={(event) => setSiteName(event.target.value)} maxLength={200} required className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5" />
          </label>
          <label className="block text-sm font-medium">
            כתובת האתר
            <input value={address} onChange={(event) => setAddress(event.target.value)} maxLength={500} required className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5" />
          </label>
          <label className="block text-sm font-medium">
            רדיוס GPS מותר (מטרים)
            <input type="number" min="1" max="50000" step="1" value={radius} onChange={(event) => setRadius(event.target.value)} required className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5" />
          </label>
          <div className="space-y-2 rounded-xl border border-blue-100 bg-blue-50/60 p-4">
            <h3 className="text-sm font-semibold">מיקום GPS של האתר (מומלץ)</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-600">
                קו רוחב
                <input type="number" step="any" value={latitude} onChange={(event) => setLatitude(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
              </label>
              <label className="text-xs font-medium text-slate-600">
                קו אורך
                <input type="number" step="any" value={longitude} onChange={(event) => setLongitude(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
              </label>
            </div>
            <button type="button" onClick={captureLocation} className="inline-flex items-center gap-2 rounded-lg border border-blue-300 bg-white px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50">
              <MapPin className="h-4 w-4" />
              השתמש במיקום שלי
            </button>
            {locationMessage && <p role="status" className="text-xs text-slate-600">{locationMessage}</p>}
          </div>
          <button type="button" onClick={goToStepTwo} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-3 font-semibold text-white hover:bg-blue-800">
            המשך לייבוא הצוות <ArrowLeft className="h-4 w-4" />
          </button>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div>
            <h2 className="text-xl font-bold">ייבוא מהיר של הצוות</h2>
            <p className="mt-1 text-sm text-slate-600">הדביקו שורה לכל עובד: שם מלא, טלפון, שכר שעתי אופציונלי. אפשר להעתיק ישירות מאקסל.</p>
          </div>
          <label className="block text-sm font-medium">
            רשימת עובדים
            <textarea value={employeesText} onChange={(event) => setEmployeesText(event.target.value)} rows={8} placeholder={'שם מלא, טלפון, שכר שעתי\nישראל ישראלי, 0501234567, 45\nדנה כהן, 0527654321'} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-sm" dir="auto" />
          </label>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="flex items-center justify-between bg-slate-50 px-3 py-2 text-sm font-semibold">
              <span>תצוגה מקדימה</span>
              <span>{validEmployees.length} תקינים מתוך {employees.length}</span>
            </div>
            {employees.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">התצוגה תופיע כאן לאחר הדבקת שורות.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {employees.map((employee) => (
                  <li key={employee.line} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                    <span className="min-w-0 flex-1">
                      <strong>{employee.name || `שורה ${employee.line}`}</strong>
                      <span className="mr-2 text-slate-600" dir="ltr">{employee.phone}</span>
                      {employee.hourlyRate !== null && <span className="mr-2 text-slate-500">{employee.hourlyRate} ₪ לשעה</span>}
                    </span>
                    <span className={employee.errors.length ? 'text-xs font-medium text-red-700' : 'text-xs font-medium text-emerald-700'}>
                      {employee.errors.length ? employee.errors.join(' · ') : 'תקין'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-wrap justify-between gap-3">
            <button type="button" onClick={() => { setError(null); setStep(1); }} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 font-semibold text-slate-700 hover:bg-slate-50">
              <ArrowRight className="h-4 w-4" /> חזרה
            </button>
            <button type="button" onClick={goToReview} disabled={employees.length === 0 || validEmployees.length !== employees.length} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
              סקירה ושיגור <ArrowLeft className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div>
            <h2 className="text-xl font-bold">שיגור והזמנת הצוות</h2>
            <p className="mt-1 text-sm text-slate-600">בדקו את הפרטים לפני השמירה וההזמנה בוואטסאפ.</p>
          </div>
          <dl className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
            <div><dt className="text-slate-500">עסק</dt><dd className="font-semibold">{companyName}</dd></div>
            <div><dt className="text-slate-500">אתר</dt><dd className="font-semibold">{siteName}</dd></div>
            <div><dt className="text-slate-500">כתובת ורדיוס</dt><dd className="font-semibold">{address} · {radius} מ׳</dd></div>
            <div><dt className="text-slate-500">צוות להזמנה</dt><dd className="font-semibold">{validEmployees.length} עובדים</dd></div>
          </dl>
          <p className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-950">
            כל עובד יקבל הודעת פתיחה בוואטסאפ עם הזמנה לשלוח אילוצי משמרות.
          </p>
          <div className="flex flex-wrap justify-between gap-3">
            <button type="button" onClick={() => { setError(null); setStep(2); }} disabled={submitting} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <ArrowRight className="h-4 w-4" /> חזרה לעריכת הצוות
            </button>
            <button type="button" onClick={() => void completeSetup()} disabled={submitting} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-5 py-3 font-semibold text-white hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-50">
              <Send className="h-4 w-4" /> {submitting ? 'שומר ושולח…' : 'שמור ושגר הזמנות'}
            </button>
          </div>
        </section>
      )}
      <nav aria-label="מידע משפטי" className="flex justify-center gap-5 py-2 text-xs text-slate-500">
        <Link href="/terms" className="underline hover:text-blue-700">תנאי שימוש</Link>
        <Link href="/privacy" className="underline hover:text-blue-700">מדיניות פרטיות</Link>
      </nav>
    </section>
  );
}
