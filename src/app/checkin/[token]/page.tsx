'use client';

import { useEffect, useState } from 'react';
import { MapPin, ShieldCheck } from 'lucide-react';

interface CheckinDetails {
  assignment: {
    date: string;
    planned_start: string;
    planned_end: string;
    actual_start_at: string | null;
    actual_end_at: string | null;
    handover_note: string | null;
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

function formatDuration(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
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
  const [handoverNote, setHandoverNote] = useState('');
  const [now, setNow] = useState(0);

  useEffect(() => {
    let active = true;
    void params.then(({ token: routeToken }) => {
      if (!active) return;
      setToken(routeToken);
      fetch(`/api/checkin?token=${encodeURIComponent(routeToken)}`)
        .then(async (response) => {
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || 'טעינת פרטי המשמרת נכשלה.');
          if (active) {
            const checkinDetails = result as CheckinDetails;
            setDetails(checkinDetails);
            setHandoverNote(checkinDetails.assignment.handover_note ?? '');
          }
        })
        .catch((cause: unknown) => {
          if (active) setError(cause instanceof Error ? cause.message : 'טעינת פרטי המשמרת נכשלה.');
        });
    });
    return () => {
      active = false;
    };
  }, [params]);

  useEffect(() => {
    if (!details?.assignment.actual_start_at || details.assignment.actual_end_at) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [details]);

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
              ...(action === 'checkout' ? { handover_note: handoverNote } : {}),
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
          const refreshedDetails = refreshedData as CheckinDetails;
          setDetails(refreshedDetails);
          setHandoverNote(refreshedDetails.assignment.handover_note ?? '');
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

  const checkedIn = Boolean(details?.assignment.actual_start_at);
  const completed = Boolean(details?.assignment.actual_end_at);
  const pendingAction = completed ? null : checkedIn ? 'checkout' : 'checkin';
  const shiftDuration =
    details?.assignment.actual_start_at && !completed && now
      ? formatDuration(now - Date.parse(details.assignment.actual_start_at))
      : details?.assignment.actual_start_at && details.assignment.actual_end_at
        ? formatDuration(
            Date.parse(details.assignment.actual_end_at) -
              Date.parse(details.assignment.actual_start_at)
          )
        : '00:00:00';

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
              <p>
                <span className="text-slate-500">שעות:</span>{' '}
                <span dir="ltr" className="inline-block tabular-nums">
                  {dateTime(details.assignment.planned_start)}–{dateTime(details.assignment.planned_end)}
                </span>
              </p>
            </div>
            {checkedIn ? (
              <div className="space-y-3 border-t border-slate-100 pt-3">
                <h2 className="font-semibold text-slate-900">תדריך אתר ופרטי גישה</h2>
                {details.site.address && (
                  <p className="text-sm"><span className="text-slate-500">כתובת:</span> {details.site.address}</p>
                )}
                <div className="flex flex-wrap gap-3 text-sm">
                  <span>קוד שער: <strong dir="ltr">{details.site.gate_code || 'לא הוגדר'}</strong></span>
                  {details.site.alarm_code && (
                    <span>קוד אזעקה: <strong dir="ltr">{details.site.alarm_code}</strong></span>
                  )}
                </div>
                {details.site.procedures && (
                  <div className="rounded-lg bg-amber-50 p-3 text-sm">
                    <h3 className="mb-1 font-semibold">נהלי אתר</h3>
                    <p className="whitespace-pre-wrap">{details.site.procedures}</p>
                  </div>
                )}
              </div>
            ) : (
              <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
                קוד השער ותדריך האתר יוצגו לאחר החתמת הכניסה.
              </p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">
              {completed ? 'סיכום המשמרת' : checkedIn ? 'משמרת פעילה' : 'החתמת נוכחות'}
            </h2>
            <p className="mb-2 text-sm">
              כניסה: {details.assignment.actual_start_at ? dateTime(details.assignment.actual_start_at) : 'טרם הוחתמה'}
              {details.assignment.checkin_distance_meters !== null && ` · ${details.assignment.checkin_distance_meters} מ׳`}
            </p>
            <p className={`${checkedIn ? 'mb-4' : 'mb-2'} text-sm`}>
              יציאה: {details.assignment.actual_end_at ? dateTime(details.assignment.actual_end_at) : 'טרם הוחתמה'}
              {details.assignment.checkout_distance_meters !== null && ` · ${details.assignment.checkout_distance_meters} מ׳`}
            </p>
            {checkedIn && (
              <div className="mb-4 rounded-xl bg-slate-900 px-4 py-4 text-center text-white">
                <p className="text-xs text-slate-300">{completed ? 'משך המשמרת' : 'משך המשמרת עד עכשיו'}</p>
                <p className="mt-1 font-mono text-3xl font-bold tabular-nums" dir="ltr">{shiftDuration}</p>
              </div>
            )}
            {distance !== null && (
              <p className={`mb-3 flex items-center gap-2 text-sm ${distance <= details.site.geofence_radius_meters ? 'text-emerald-700' : 'text-red-700'}`}>
                <MapPin className="h-4 w-4" />
                מרחק נוכחי מהאתר: {distance} מ׳ (טווח מותר: {details.site.geofence_radius_meters} מ׳)
              </p>
            )}
            {pendingAction === 'checkout' && (
              <label className="mb-4 block text-sm font-medium text-slate-700">
                הערות חפיפה / דיווח אירועים למשמרת הבאה
                <textarea
                  value={handoverNote}
                  onChange={(event) => setHandoverNote(event.target.value)}
                  maxLength={5000}
                  rows={4}
                  placeholder="הערות למשמרת הבאה (לא חובה)"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
                />
              </label>
            )}
            {pendingAction ? (
              <button
                type="button"
                onClick={() => void handleStamp(pendingAction)}
                disabled={busy}
                className="min-h-14 w-full rounded-xl bg-blue-700 px-5 py-4 text-lg font-bold text-white shadow-sm hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60"
              >
                {busy
                  ? 'מאמת GPS ושומר…'
                  : pendingAction === 'checkin'
                    ? 'החתם כניסה למשמרת (GPS)'
                    : 'סיום משמרת והחתמת יציאה (GPS)'}
              </button>
            ) : (
              <div className="space-y-2 rounded-lg bg-emerald-50 p-3 text-center text-emerald-800">
                <p className="font-semibold">המשמרת הושלמה והיציאה הוחתמה.</p>
                {details.assignment.handover_note && (
                  <p className="whitespace-pre-wrap text-sm">
                    <span className="font-semibold">הערות חפיפה:</span> {details.assignment.handover_note}
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      ) : null}
    </main>
  );
}
