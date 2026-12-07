'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Employee, EmployeeCertification, Site } from '@/lib/scheduler';
import { AlertCircle, Pencil, Plus, Trash2, X } from 'lucide-react';

interface CertificationFormRow {
  key: string;
  name: string;
  expires_at: string;
}

function getApiError(value: unknown): string | null {
  if (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof value.error === 'string'
  ) {
    return value.error;
  }
  return null;
}

function getCertificationStatus(expiresAt: string | null, today: string) {
  if (!expiresAt) return 'missing';
  if (today && expiresAt < today) return 'expired';
  if (!today) return 'valid';
  const daysUntilExpiry =
    (Date.parse(`${expiresAt}T00:00:00.000Z`) - Date.parse(`${today}T00:00:00.000Z`)) /
    (24 * 60 * 60 * 1000);
  return daysUntilExpiry <= 30 ? 'expiring' : 'valid';
}

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [hourlyRate, setHourlyRate] = useState('42');
  const [maxWeeklyHours, setMaxWeeklyHours] = useState('45');
  const [certifications, setCertifications] = useState<CertificationFormRow[]>([]);
  const [blockedSites, setBlockedSites] = useState<string[]>([]);
  const [isVeteran, setIsVeteran] = useState(false);
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);
  const [deletingEmployeeId, setDeletingEmployeeId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [today, setToday] = useState('');

  const load = async () => {
    const [eRes, sRes] = await Promise.all([
      supabase.from('employees').select('*').order('full_name'),
      supabase.from('sites').select('*'),
    ]);
    const now = new Date();
    setToday(
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
        now.getDate()
      ).padStart(2, '0')}`
    );
    if (eRes.data) setEmployees(eRes.data);
    if (sRes.data) setSites(sRes.data);
  };

  useEffect(() => {
    load();
  }, []);

  const resetForm = () => {
    setFullName('');
    setPhone('');
    setHourlyRate('42');
    setMaxWeeklyHours('45');
    setCertifications([]);
    setBlockedSites([]);
    setIsVeteran(false);
    setEditingEmployeeId(null);
  };

  const startEditing = (employee: Employee) => {
    setEditingEmployeeId(employee.id);
    setFullName(employee.full_name);
    setPhone(employee.phone);
    setHourlyRate(String(employee.hourly_rate ?? 42));
    setMaxWeeklyHours(String(employee.max_weekly_hours ?? 45));
    setCertifications(
      (employee.certifications ?? []).map((certification, index) => ({
        key: `${employee.id}:${index}`,
        name: certification.name,
        expires_at: certification.expires_at ?? '',
      }))
    );
    setBlockedSites(employee.blocked_site_ids ?? []);
    setIsVeteran(employee.is_veteran === true);
    setSaveError(null);
    setSaveMessage(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim()) {
      setSaveError('יש להזין שם מלא ומספר טלפון.');
      return;
    }
    const hourlyRateValue = Number(hourlyRate);
    const maxWeeklyHoursValue = Number(maxWeeklyHours);
    if (
      !Number.isFinite(hourlyRateValue) ||
      hourlyRateValue < 0 ||
      !Number.isInteger(maxWeeklyHoursValue) ||
      maxWeeklyHoursValue < 1 ||
      maxWeeklyHoursValue > 168
    ) {
      setSaveError('יש להזין שכר שעתי תקין ומקסימום שעות שבועיות בין 1 ל-168.');
      return;
    }

    setSaveError(null);
    setSaveMessage(null);
    const employeeCertifications: EmployeeCertification[] = certifications
      .filter((certification) => certification.name.trim())
      .map((certification) => ({
        name: certification.name.trim(),
        expires_at: certification.expires_at || null,
      }));
    if (employeeCertifications.some((certification) => !certification.expires_at)) {
      setSaveError('יש להזין תאריך תפוגה לכל הסמכה.');
      return;
    }

    const employeeData = {
      full_name: fullName,
      phone,
      hourly_rate: hourlyRateValue,
      max_weekly_hours: maxWeeklyHoursValue,
      certifications: employeeCertifications,
      cert_expiry_date:
        employeeCertifications
          .map((certification) => certification.expires_at)
          .filter((date): date is string => Boolean(date))
          .sort()[0] ?? null,
      blocked_site_ids: blockedSites,
      is_veteran: isVeteran,
    };
    const result = editingEmployeeId
      ? await supabase
          .from('employees')
          .update(employeeData)
          .eq('id', editingEmployeeId)
          .select('id')
          .single()
      : await supabase
          .from('employees')
          .insert({ ...employeeData, is_active: true })
          .select('id')
          .single();

    if (result.error) {
      setSaveError(`שמירת העובד נכשלה: ${result.error.message}`);
      return;
    }
    if (!result.data) {
      setSaveError('שמירת העובד לא אושרה במסד הנתונים.');
      return;
    }

    setSaveMessage(editingEmployeeId ? 'פרטי העובד עודכנו.' : 'העובד נוסף בהצלחה.');
    resetForm();
    await load();
  };

  const handleDelete = async (employee: Employee) => {
    if (!window.confirm(`למחוק את העובד/ת ${employee.full_name}?`)) return;
    setDeletingEmployeeId(employee.id);
    setSaveError(null);
    setSaveMessage(null);

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session?.access_token) {
        setSaveError('יש להתחבר למערכת כדי למחוק עובד.');
        return;
      }

      const response = await fetch(`/api/employees/${encodeURIComponent(employee.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const responseBody: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setSaveError(getApiError(responseBody) ?? 'מחיקת העובד נכשלה. נסו שוב.');
        return;
      }

      setSaveMessage('העובד נמחק בהצלחה.');
      await load();
    } catch (cause) {
      console.error('Failed to delete employee from the employee screen:', cause);
      setSaveError('מחיקת העובד נכשלה עקב שגיאת תקשורת. נסו שוב.');
    } finally {
      setDeletingEmployeeId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <h2 className="text-2xl font-bold">ניהול עובדים וכשירויות</h2>

      <form onSubmit={handleAdd} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
        <h3 className="font-semibold text-sm">
          {editingEmployeeId ? 'עריכת עובד' : 'הוספת עובד חדש'}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <input
            placeholder="שם מלא"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
            required
          />
          <input
            placeholder="טלפון (למשל 972501234567)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
            required
          />
          <input
            type="number"
            placeholder="שכר שעתי (₪)"
            aria-label="שכר שעתי בסיסי בשקלים"
            value={hourlyRate}
            onChange={(e) => setHourlyRate(e.target.value)}
            min="0"
            step="0.01"
            className="border rounded-lg px-3 py-2 text-sm"
          />
          <input
            type="number"
            placeholder="מקסימום שעות שבועיות"
            aria-label="מקסימום שעות שבועיות"
            value={maxWeeklyHours}
            onChange={(e) => setMaxWeeklyHours(e.target.value)}
            min="1"
            max="168"
            step="1"
            className="border rounded-lg px-3 py-2 text-sm"
          />
          <div>
            <label className="text-xs text-slate-500 block mb-1">פסילה מאתרים (החזק Ctrl/Cmd לבחירה מרובה)</label>
            <select
              multiple
              value={blockedSites}
              onChange={(e) => setBlockedSites(Array.from(e.target.selectedOptions, (o) => o.value))}
              className="border rounded-lg px-2 py-1 text-xs w-full h-16"
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 self-center rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm font-medium text-amber-900">
            <input
              type="checkbox"
              checked={isVeteran}
              onChange={(e) => setIsVeteran(e.target.checked)}
              className="h-4 w-4 accent-amber-600"
            />
            עובד ותיק / בכיר
          </label>
        </div>
        <div className="space-y-3 rounded-lg border border-slate-200 p-4">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-sm font-semibold text-slate-800">הסמכות ורישיונות</h4>
            <button
              type="button"
              onClick={() =>
                setCertifications((current) => [
                  ...current,
                  { key: crypto.randomUUID(), name: '', expires_at: '' },
                ])
              }
              className="inline-flex items-center gap-1 rounded-md border border-blue-200 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
            >
              <Plus className="h-3.5 w-3.5" />
              הוסף הסמכה
            </button>
          </div>
          {certifications.length === 0 ? (
            <p className="text-xs text-slate-500">לא הוגדרו הסמכות לעובד.</p>
          ) : (
            <div className="space-y-2">
              {certifications.map((certification) => (
                <div
                  key={certification.key}
                  className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
                >
                  <input
                    value={certification.name}
                    onChange={(event) =>
                      setCertifications((current) =>
                        current.map((item) =>
                          item.key === certification.key
                            ? { ...item, name: event.target.value }
                            : item
                        )
                      )
                    }
                    placeholder="שם ההסמכה (למשל: נשק ארגוני)"
                    aria-label="שם ההסמכה"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <label className="text-xs text-slate-500">
                    תאריך תפוגה
                    <input
                      type="date"
                      value={certification.expires_at}
                      onChange={(event) =>
                        setCertifications((current) =>
                          current.map((item) =>
                            item.key === certification.key
                              ? { ...item, expires_at: event.target.value }
                              : item
                          )
                        )
                      }
                      aria-label={`תאריך תפוגה עבור ${certification.name || 'הסמכה חדשה'}`}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setCertifications((current) =>
                        current.filter((item) => item.key !== certification.key)
                      )
                    }
                    aria-label={`הסרת הסמכה ${certification.name || ''}`}
                    className="self-end rounded-md p-2 text-slate-400 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
        {saveMessage && <p role="status" className="text-sm text-emerald-700">{saveMessage}</p>}
        <button
          type="submit"
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700"
        >
          <Plus className="w-4 h-4" />
          {editingEmployeeId ? 'עדכן עובד' : 'שמור עובד'}
        </button>
        {editingEmployeeId && (
          <button
            type="button"
            onClick={resetForm}
            className="mr-2 inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
            ביטול עריכה
          </button>
        )}
      </form>

      <div className="w-full overflow-x-auto touch-pan-x rounded-xl border border-slate-200 bg-white">
        <div className="w-full overflow-x-auto touch-pan-x">
        <table className="w-full text-right text-sm">
          <thead className="bg-slate-100 border-b">
            <tr>
              <th className="p-3">שם</th>
              <th className="p-3">טלפון</th>
              <th className="p-3">שכר שעתי</th>
              <th className="p-3">מקסימום שעות שבועיות</th>
              <th className="p-3">הסמכות ותוקף</th>
              <th className="p-3">אתרים חסומים</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {employees.map((emp) => (
              <tr key={emp.id} className="border-b hover:bg-slate-50">
                <td className="p-3 font-medium">
                  <div className="flex flex-wrap items-center gap-2">
                    {emp.full_name}
                    {emp.is_veteran && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        ותיק / בכיר
                      </span>
                    )}
                  </div>
                </td>
                <td className="p-3 text-slate-600" dir="ltr">
                  {emp.phone}
                </td>
                <td className="p-3">{emp.hourly_rate} ₪</td>
                <td className="p-3">{emp.max_weekly_hours}</td>
                <td className="p-3">
                  <div className="flex flex-wrap gap-1">
                    {(emp.certifications || []).map((certification, index) => {
                      const status = getCertificationStatus(certification.expires_at, today);
                      const statusStyle =
                        status === 'expired'
                          ? 'bg-red-100 text-red-800'
                          : status === 'expiring' || status === 'missing'
                            ? 'bg-orange-100 text-orange-800'
                            : 'bg-blue-100 text-blue-800';
                      const expiryLabel =
                        status === 'expired'
                          ? 'פג תוקף'
                          : status === 'expiring'
                            ? `פג בקרוב: ${certification.expires_at}`
                            : status === 'missing'
                              ? 'תאריך תפוגה חסר'
                              : `בתוקף עד ${certification.expires_at}`;
                      return (
                        <span
                          key={`${certification.name}-${index}`}
                          title={expiryLabel}
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs ${statusStyle}`}
                        >
                          {(status === 'expired' || status === 'expiring' || status === 'missing') && (
                            <AlertCircle className="h-3 w-3" />
                          )}
                          {certification.name}: {expiryLabel}
                        </span>
                      );
                    })}
                  </div>
                </td>
                <td className="p-3 text-xs text-red-600">
                  {(emp.blocked_site_ids || [])
                    .map((id) => sites.find((s) => s.id === id)?.name)
                    .filter(Boolean)
                    .join(', ') || '—'}
                </td>
                <td className="p-3">
                  <button
                    type="button"
                    onClick={() => startEditing(emp)}
                    aria-label={`עריכת פרטי ${emp.full_name}`}
                    className="mr-2 text-slate-400 hover:text-blue-600"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(emp)}
                    disabled={deletingEmployeeId === emp.id}
                    aria-label={`מחיקת ${emp.full_name}`}
                    className="text-slate-400 hover:text-red-600"
                  >
                    {deletingEmployeeId === emp.id ? (
                      <span className="text-xs">מוחק…</span>
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
