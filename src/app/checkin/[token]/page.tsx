'use client';

import { useEffect, useState } from 'react';
import { MapPin, ShieldCheck } from 'lucide-react';

interface CheckinDetails {
  assignment: {
    date: string;
    planned_start: string;
    planned_end: string;
    actual_start: string | null;
    actual_end: string | null;
    checkin_distance_meters: number | null;
    checkout_distance_meters: number | null;
  };
  employee_name: string;
  shift_name: string;
  site: {
    id: string;
    name: string;
    address: string | null;
    gate_code: string | null;
    alarm_code: string | null;
    procedures: string | null;
    latitude: number | null;
    longitude: number | null;
    geofence_radius_meters: number;
  };
}

function dateTime(value: string) {
  return new Intl.DateTimeFormat('he-IL', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function distanceBetween(lat1: number, lng1: number, lat2: number, lng2: number) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(lat2 - lat1);
  const dLng = radians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function CheckinPage({ params }: { params: Promise<{ token: string }> }) {
  const [token, setToken] = useState('');
  const [details, setDetails] = useState<CheckinDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [distance, setDistance] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void params.then(({ token: routeToken }) => {
      if (!active) return;
      setToken(routeToken);
      fetch(`/api/checkin?token=${encodeURIComponent(routeToken)}`)
        .then(async (response) => {
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || 'טעינת פרטי המשמרת נכשלה.');
          if (active) setDetails(result as CheckinDetails);
        })
        .catch((cause: unknown) => {
          if (active) setError(cause instanceof Error ? cause.message : 'טעינת פרטי המשמרת נכשלה.');
        });
    });
    return () => {
      active = false;
    };
  }, [params]);

  const handleStamp = async (action: 'checkin' | 'checkout') => {
    if (!navigator.geolocation) {
      setError('המכשיר אינו תומך בקבלת מיקום GPS.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        const liveDistance =
          details?.site.latitude !== null &&
          details?.site.latitude !== undefined &&
          details.site.longitude !== null
            ? distanceBetween(coords.latitude, coords.longitude, details.site.latitude, details.site.longitude)
            : null;
        setDistance(liveDistance === null ? null : Math.round(liveDistance));
        try {
          const response = await fetch('/api/checkin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token,
              action,
              lat: coords.latitude,
              lng: coords.longitude,
            }),
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || 'החתמת המיקום נכשלה.');
          setNotice(
            `${action === 'checkin' ? 'הכניסה' : 'היציאה'} נשמרה בהצלחה${
              result.distance_meters === null ? '.' : `, במרחק ${result.distance_meters} מטר מהאתר.`
            }`
          );
          const refreshed = await fetch(`/api/checkin?token=${encodeURIComponent(token)}`);
          const refreshedData = await refreshed.json();
          if (!refreshed.ok) throw new Error(refreshedData.error || 'רענון פרטי המשמרת נכשל.');
          setDetails(refreshedData as CheckinDetails);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'החתמת המיקום נכשלה.');
        } finally {
          setBusy(false);
        }
      },
      (cause) => {
        setError(
          cause.code === cause.PERMISSION_DENIED
            ? 'לא ניתנה הרשאת מיקום. אפשר הרשאת GPS לדפדפן ונסה שוב.'
            : 'לא ניתן לקבל מיקום GPS. ודא שהמיקום מופעל ונסה שוב.'
        );
        setBusy(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const pendingAction = details?.assignment.actual_start
    ? details.assignment.actual_end
      ? null
      : 'checkout'
    : 'checkin';

  return (
    <main className="mx-auto min-h-screen w-full max-w-lg px-4 py-6 sm:py-10" dir="rtl">
      <header className="mb-6 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-100 text-blue-700">
          <ShieldCheck className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900">החתמת נוכחות GPS</h1>
        <p className="mt-1 text-sm text-slate-500">ShiftFlow IL · לעובד/ת השטח</p>
      </header>

      {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {!details && !error ? (
        <p className="text-center text-slate-500">טוען פרטי משמרת…</p>
      ) : details ? (
        <div className="space-y-4">
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-lg font-bold">{details.employee_name}</p>
            <div className="grid grid-cols-1 gap-2 text-sm md:grid-cols-2">
              <p><span className="text-slate-500">אתר:</span> {details.site.name}</p>
              <p><span className="text-slate-500">משמרת:</span> {details.shift_name}</p>
              <p><span className="text-slate-500">תאריך:</span> {details.assignment.date}</p>
              <p><span className="text-slate-500">שעות:</span> {dateTime(details.assignment.planned_start)}–{dateTime(details.assignment.planned_end)}</p>
            </div>
            {details.site.address && <p className="text-sm"><span className="text-slate-500">כתובת:</span> {details.site.address}</p>}
            <div className="flex flex-wrap gap-3 text-sm">
              {details.site.gate_code && <span>קוד שער: <strong dir="ltr">{details.site.gate_code}</strong></span>}
              {details.site.alarm_code && <span>קוד אזעקה: <strong dir="ltr">{details.site.alarm_code}</strong></span>}
            </div>
            {details.site.procedures && (
              <div className="rounded-lg bg-amber-50 p-3 text-sm">
                <h2 className="mb-1 font-semibold">נהלי אתר</h2>
                <p className="whitespace-pre-wrap">{details.site.procedures}</p>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">סטטוס נוכחות</h2>
            <p className="mb-2 text-sm">
              כניסה: {details.assignment.actual_start ? dateTime(details.assignment.actual_start) : 'טרם הוחתמה'}
              {details.assignment.checkin_distance_meters !== null && ` · ${details.assignment.checkin_distance_meters} מ׳`}
            </p>
            <p className="mb-4 text-sm">
              יציאה: {details.assignment.actual_end ? dateTime(details.assignment.actual_end) : 'טרם הוחתמה'}
              {details.assignment.checkout_distance_meters !== null && ` · ${details.assignment.checkout_distance_meters} מ׳`}
            </p>
            {distance !== null && (
              <p className={`mb-3 flex items-center gap-2 text-sm ${distance <= details.site.geofence_radius_meters ? 'text-emerald-700' : 'text-red-700'}`}>
                <MapPin className="h-4 w-4" />
                מרחק נוכחי מהאתר: {distance} מ׳ (טווח מותר: {details.site.geofence_radius_meters} מ׳)
              </p>
            )}
            {pendingAction ? (
              <button
                type="button"
                onClick={() => void handleStamp(pendingAction)}
                disabled={busy}
                className="min-h-14 w-full rounded-xl bg-blue-700 px-5 py-4 text-lg font-bold text-white shadow-sm hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60"
              >
                {busy ? 'מאמת GPS ושומר…' : pendingAction === 'checkin' ? 'החתמת כניסה למשמרת (GPS)' : 'החתמת יציאה ממשמרת (GPS)'}
              </button>
            ) : (
              <p className="rounded-lg bg-emerald-50 p-3 text-center font-semibold text-emerald-800">המשמרת הושלמה והיציאה הוחתמה.</p>
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}
