'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Employee, Site } from '@/lib/scheduler';
import { Plus, Trash2, AlertCircle } from 'lucide-react';

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [hourlyRate, setHourlyRate] = useState('42');
  const [certs, setCerts] = useState('');
  const [expiry, setExpiry] = useState('');
  const [blockedSites, setBlockedSites] = useState<string[]>([]);

  const load = async () => {
    const [eRes, sRes] = await Promise.all([
      supabase.from('employees').select('*').order('full_name'),
      supabase.from('sites').select('*'),
    ]);
    if (eRes.data) setEmployees(eRes.data);
    if (sRes.data) setSites(sRes.data);
  };

  useEffect(() => {
    load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName || !phone) return;
    await supabase.from('employees').insert({
      full_name: fullName,
      phone,
      hourly_rate: Number(hourlyRate) || 40,
      max_weekly_hours: 42,
      certifications: certs
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
      cert_expiry_date: expiry || null,
      blocked_site_ids: blockedSites,
      is_active: true,
    });
    setFullName('');
    setPhone('');
    setCerts('');
    setExpiry('');
    setBlockedSites([]);
    load();
  };

  const isExpiringSoon = (dateStr: string | null) => {
    if (!dateStr) return false;
    const diffDays = (new Date(dateStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    return diffDays <= 30;
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <h2 className="text-2xl font-bold">ניהול עובדים וכשירויות</h2>

      <form onSubmit={handleAdd} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
        <h3 className="font-semibold text-sm">הוספת עובד חדש</h3>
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
            value={hourlyRate}
            onChange={(e) => setHourlyRate(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
          />
          <input
            placeholder="הסמכות מופרדות בפסיק (נשק ארגוני, סיווג)"
            value={certs}
            onChange={(e) => setCerts(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
          />
          <div>
            <label className="text-xs text-slate-500 block mb-1">תוקף הסמכה/רישיון</label>
            <input
              type="date"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className="border rounded-lg px-3 py-1.5 text-sm w-full"
            />
          </div>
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
        </div>
        <button
          type="submit"
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700"
        >
          <Plus className="w-4 h-4" />
          שמור עובד
        </button>
      </form>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <table className="w-full text-right text-sm">
          <thead className="bg-slate-100 border-b">
            <tr>
              <th className="p-3">שם</th>
              <th className="p-3">טלפון</th>
              <th className="p-3">שכר שעתי</th>
              <th className="p-3">הסמכות ותוקף</th>
              <th className="p-3">אתרים חסומים</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {employees.map((emp) => (
              <tr key={emp.id} className="border-b hover:bg-slate-50">
                <td className="p-3 font-medium">{emp.full_name}</td>
                <td className="p-3 text-slate-600" dir="ltr">
                  {emp.phone}
                </td>
                <td className="p-3">{emp.hourly_rate} ₪</td>
                <td className="p-3">
                  <div className="flex flex-wrap gap-1">
                    {(emp.certifications || []).map((c) => (
                      <span key={c} className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded text-xs">
                        {c}
                      </span>
                    ))}
                  </div>
                  {emp.cert_expiry_date && (
                    <div
                      className={`text-xs mt-1 flex items-center gap-1 ${
                        isExpiringSoon(emp.cert_expiry_date) ? 'text-red-600 font-bold' : 'text-slate-500'
                      }`}
                    >
                      {isExpiringSoon(emp.cert_expiry_date) && <AlertCircle className="w-3.5 h-3.5" />}
                      תוקף: {emp.cert_expiry_date}
                    </div>
                  )}
                </td>
                <td className="p-3 text-xs text-red-600">
                  {(emp.blocked_site_ids || [])
                    .map((id) => sites.find((s) => s.id === id)?.name)
                    .filter(Boolean)
                    .join(', ') || '—'}
                </td>
                <td className="p-3">
                  <button
                    onClick={async () => {
                      await supabase.from('employees').delete().eq('id', emp.id);
                      load();
                    }}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
