'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Site, ShiftTemplate } from '@/lib/scheduler';
import { Minus, Plus, Trash2 } from 'lucide-react';

export default function SitesPage() {
  const [sites, setSites] = useState<Site[]>([]);
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [siteName, setSiteName] = useState('');
  const [clientName, setClientName] = useState('');
  const [reqCerts, setReqCerts] = useState('');

  const [tplSiteId, setTplSiteId] = useState('');
  const [tplName, setTplName] = useState('');
  const [startTime, setStartTime] = useState('07:00');
  const [endTime, setEndTime] = useState('15:00');
  const [headcount, setHeadcount] = useState('1');
  const [savingHeadcountIds, setSavingHeadcountIds] = useState<string[]>([]);
  const [headcountError, setHeadcountError] = useState<string | null>(null);

  const load = async () => {
    const [sRes, tRes] = await Promise.all([
      supabase.from('sites').select('*'),
      supabase.from('shift_templates').select('*'),
    ]);
    if (sRes.data) {
      setSites(sRes.data);
      if (sRes.data.length > 0 && !tplSiteId) setTplSiteId(sRes.data[0].id);
    }
    if (tRes.data) setTemplates(tRes.data);
  };

  useEffect(() => {
    load();
  }, []);

  const handleAddSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteName) return;
    await supabase.from('sites').insert({
      name: siteName,
      client_name: clientName,
      required_certs: reqCerts
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
      is_active: true,
    });
    setSiteName('');
    setClientName('');
    setReqCerts('');
    load();
  };

  const handleAddTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplSiteId || !tplName) return;
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    let dur = (eh * 60 + em - (sh * 60 + sm)) / 60;
    if (dur <= 0) dur += 24;

    await supabase.from('shift_templates').insert({
      site_id: tplSiteId,
      name: tplName,
      days_of_week: [0, 1, 2, 3, 4, 5, 6],
      start_time: startTime,
      end_time: endTime,
      duration_hours: dur,
      required_headcount: Number(headcount) || 1,
    });
    setTplName('');
    load();
  };

  const updateHeadcount = async (templateId: string, change: -1 | 1) => {
    const template = templates.find((item) => item.id === templateId);
    if (!template || savingHeadcountIds.includes(templateId)) return;

    const requiredHeadcount = Math.max(1, template.required_headcount + change);
    if (requiredHeadcount === template.required_headcount) return;

    setSavingHeadcountIds((current) => [...current, templateId]);
    setHeadcountError(null);
    try {
      const { error } = await supabase
        .from('shift_templates')
        .update({ required_headcount: requiredHeadcount })
        .eq('id', templateId);
      if (error) throw error;

      setTemplates((current) =>
        current.map((item) =>
          item.id === templateId ? { ...item, required_headcount: requiredHeadcount } : item
        )
      );
    } catch (error) {
      setHeadcountError(
        `עדכון תקן העובדים נכשל: ${
          error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.'
        }`
      );
    } finally {
      setSavingHeadcountIds((current) => current.filter((id) => id !== templateId));
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <h2 className="text-2xl font-bold">אתרים ותבניות משמרת</h2>
      {headcountError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {headcountError}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form onSubmit={handleAddSite} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
          <h3 className="font-semibold text-sm">הוספת אתר חדש</h3>
          <input
            placeholder="שם האתר"
            value={siteName}
            onChange={(e) => setSiteName(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm w-full"
            required
          />
          <input
            placeholder="שם הלקוח"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm w-full"
          />
          <input
            placeholder="הסמכות נדרשות (מופרדות בפסיק)"
            value={reqCerts}
            onChange={(e) => setReqCerts(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm w-full"
          />
          <button className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold">
            <Plus className="w-4 h-4" />
            הוסף אתר
          </button>
        </form>

        <form onSubmit={handleAddTemplate} className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
          <h3 className="font-semibold text-sm">הוספת תבנית משמרת לאתר</h3>
          <select
            value={tplSiteId}
            onChange={(e) => setTplSiteId(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm w-full"
          >
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input
            placeholder="שם המשמרת (למשל: לילה 22:00-08:00)"
            value={tplName}
            onChange={(e) => setTplName(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm w-full"
            required
          />
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-xs text-slate-500">התחלה</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="border rounded-lg px-2 py-1.5 text-sm w-full"
              />
            </div>
            <div>
              <label className="text-xs text-slate-500">סיום</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="border rounded-lg px-2 py-1.5 text-sm w-full"
              />
            </div>
            <div>
              <label className="text-xs text-slate-500">תקן עובדים</label>
              <input
                type="number"
                min="1"
                value={headcount}
                onChange={(e) => setHeadcount(e.target.value)}
                className="border rounded-lg px-2 py-1.5 text-sm w-full"
              />
            </div>
          </div>
          <button className="flex items-center gap-2 bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-semibold">
            <Plus className="w-4 h-4" />
            הוסף תבנית משמרת
          </button>
        </form>
      </div>

      <div className="space-y-4">
        {sites.map((site) => (
          <div key={site.id} className="bg-white p-5 rounded-xl border border-slate-200">
            <div className="flex justify-between items-center mb-3">
              <div>
                <h4 className="font-bold text-lg">{site.name}</h4>
                <p className="text-xs text-slate-500">
                  לקוח: {site.client_name || '—'} | דרישות סף: {(site.required_certs || []).join(', ') || 'ללא'}
                </p>
              </div>
              <button
                onClick={async () => {
                  await supabase.from('sites').delete().eq('id', site.id);
                  load();
                }}
                className="text-slate-400 hover:text-red-600"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {templates
                .filter((t) => t.site_id === site.id)
                .map((t) => (
                  <div key={t.id} className="p-3 bg-slate-50 rounded-lg border text-xs flex justify-between items-center gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold">{t.name}</div>
                      <div className="text-slate-500 mt-1">
                        {t.start_time.slice(0, 5)}–{t.end_time.slice(0, 5)} ({t.duration_hours} ש׳)
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <span className="text-slate-600">תקן עובדים</span>
                        <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white p-0.5">
                          <button
                            type="button"
                            onClick={() => void updateHeadcount(t.id, -1)}
                            disabled={t.required_headcount <= 1 || savingHeadcountIds.includes(t.id)}
                            aria-label={`הפחתת תקן עובדים עבור ${t.name}`}
                            className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-5 text-center font-semibold text-slate-900">
                            {t.required_headcount}
                          </span>
                          <button
                            type="button"
                            onClick={() => void updateHeadcount(t.id, 1)}
                            disabled={savingHeadcountIds.includes(t.id)}
                            aria-label={`הגדלת תקן עובדים עבור ${t.name}`}
                            className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:cursor-wait disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await supabase.from('shift_templates').delete().eq('id', t.id);
                        load();
                      }}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
