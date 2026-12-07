'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { supabase } from '@/lib/supabase';
import { Site, ShiftTemplate } from '@/lib/scheduler';
import { Copy, MapPin, Minus, Plus, Trash2, Upload, X } from 'lucide-react';

function SiteDossier({ site, onClose, onSaved }: {
  site: Site;
  onClose: () => void;
  onSaved: (site: Site) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(site);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all(
      (draft.asset_paths ?? []).map(async (path) => {
        const { data, error: signedUrlError } = await supabase.storage
          .from('site-assets')
          .createSignedUrl(path, 3600);
        if (signedUrlError) throw signedUrlError;
        return [path, data.signedUrl] as const;
      })
    )
      .then((entries) => {
        if (active) setAssetUrls(Object.fromEntries(entries));
      })
      .catch((cause: unknown) => {
        if (active) setError(`טעינת תמונות האתר נכשלה: ${cause instanceof Error ? cause.message : 'שגיאה לא צפויה.'}`);
      });
    return () => {
      active = false;
    };
  }, [draft.asset_paths]);

  const copyValue = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 2000);
    } catch (cause) {
      setError(`העתקת ${label} נכשלה: ${cause instanceof Error ? cause.message : 'בדוק את הרשאת הלוח בדפדפן.'}`);
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const { error: saveError } = await supabase
      .from('sites')
      .update({
        address: draft.address,
        gate_code: draft.gate_code,
        alarm_code: draft.alarm_code,
        procedures: draft.procedures,
        contacts: draft.contacts,
        asset_paths: draft.asset_paths,
        latitude: draft.latitude,
        longitude: draft.longitude,
        geofence_radius_meters: draft.geofence_radius_meters,
      })
      .eq('id', site.id);
    setSaving(false);
    if (saveError) {
      setError(`שמירת תיק האתר נכשלה: ${saveError.message}`);
      return;
    }
    onSaved(draft);
    setEditing(false);
  };

  const setField = <K extends keyof Site>(key: K, value: Site[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const captureLocation = () => {
    if (!navigator.geolocation) {
      setError('המכשיר אינו תומך בקבלת מיקום GPS.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setField('latitude', coords.latitude);
        setField('longitude', coords.longitude);
      },
      (cause) => setError(`קבלת מיקום נכשלה: ${cause.message}`),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const uploadAssets = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) {
      setError(`נדרשת התחברות להעלאת תמונות${userError ? `: ${userError.message}` : '.'}`);
      return;
    }
    setError(null);
    for (const file of files) {
      const safeName = file.name.trim().replace(/[^a-zA-Z0-9._-]/g, '_') || 'asset';
      const path = `${user.id}/${site.id}/${Date.now()}_${safeName}`;
      const { error: uploadError } = await supabase.storage.from('site-assets').upload(path, file);
      if (uploadError) {
        setError(`העלאת ${file.name} נכשלה: ${uploadError.message}`);
        return;
      }
      const { data, error: signedUrlError } = await supabase.storage
        .from('site-assets')
        .createSignedUrl(path, 3600);
      if (signedUrlError) {
        setError(`יצירת קישור לתמונה נכשלה: ${signedUrlError.message}`);
        return;
      }
      setDraft((current) => ({ ...current, asset_paths: [...current.asset_paths, path] }));
      setAssetUrls((current) => ({ ...current, [path]: data.signedUrl }));
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/50 p-4 sm:items-center">
      <section role="dialog" aria-modal="true" aria-labelledby="site-dossier-title" className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl sm:p-6">
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="site-dossier-title" className="text-xl font-bold">תיק אתר / מנהל · {site.name}</h2>
            <p className="mt-1 text-sm text-slate-500">{editing ? 'מצב עריכה' : 'תצוגת שטח'}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setEditing((value) => !value)} className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-slate-50">
              {editing ? 'תצוגת שטח' : 'עריכה'}
            </button>
            <button type="button" onClick={onClose} aria-label="סגירת תיק אתר" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
          </div>
        </header>

        {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {([
              ['address', 'כתובת'],
              ['gate_code', 'קוד שער'],
              ['alarm_code', 'קוד אזעקה'],
            ] as const).map(([key, label]) => (
              <div key={key} className={key === 'address' ? 'sm:col-span-2' : ''}>
                <label className="mb-1 block text-xs font-semibold text-slate-600">{label}</label>
                {editing ? (
                  <input value={draft[key] ?? ''} onChange={(event) => setField(key, event.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
                ) : (
                  <div className="flex min-w-0 items-center gap-2 rounded-lg bg-slate-50 p-3">
                    <span className="min-w-0 flex-1 break-words" dir={key === 'address' ? 'rtl' : 'ltr'}>{draft[key] || 'לא הוגדר'}</span>
                    {draft[key] && <button type="button" onClick={() => void copyValue(label, draft[key] ?? '')} className="shrink-0 rounded-md border bg-white px-2 py-1 text-xs">{copied === label ? 'הועתק' : <><Copy className="ml-1 inline h-3 w-3" />העתק</>}</button>}
                  </div>
                )}
              </div>
            ))}
          </div>

          <label className="block text-xs font-semibold text-slate-600">
            נהלים והוראות עמדה
            {editing ? (
              <textarea value={draft.procedures ?? ''} onChange={(event) => setField('procedures', event.target.value)} rows={5} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal" />
            ) : (
              <p className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm font-normal text-slate-800">{draft.procedures || 'לא הוגדרו נהלים.'}</p>
            )}
          </label>

          <section>
            <h3 className="mb-2 text-sm font-semibold">אנשי קשר</h3>
            <div className="space-y-2">
              {draft.contacts.map((contact, index) => (
                <div key={`${contact.name}-${index}`} className={editing ? 'grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]' : 'flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3'}>
                  {editing ? (
                    <>
                      <input aria-label="שם איש קשר" placeholder="שם" value={contact.name} onChange={(event) => setField('contacts', draft.contacts.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} className="min-w-0 rounded border px-2 py-2" />
                      <input aria-label="תפקיד איש קשר" placeholder="תפקיד" value={contact.role} onChange={(event) => setField('contacts', draft.contacts.map((item, i) => i === index ? { ...item, role: event.target.value } : item))} className="min-w-0 rounded border px-2 py-2" />
                      <input aria-label="טלפון איש קשר" placeholder="טלפון" value={contact.phone} onChange={(event) => setField('contacts', draft.contacts.map((item, i) => i === index ? { ...item, phone: event.target.value } : item))} className="min-w-0 rounded border px-2 py-2" />
                      <button type="button" onClick={() => setField('contacts', draft.contacts.filter((_, i) => i !== index))} aria-label="הסרת איש קשר" className="rounded px-2 text-red-700">×</button>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0"><strong>{contact.name}</strong>{contact.role && <span className="mr-2 text-sm text-slate-500">{contact.role}</span>}</span>
                      <a href={`tel:${contact.phone}`} dir="ltr" className="font-medium text-blue-700 underline">{contact.phone}</a>
                    </>
                  )}
                </div>
              ))}
              {draft.contacts.length === 0 && <p className="text-sm text-slate-500">לא הוגדרו אנשי קשר.</p>}
              {editing && <button type="button" onClick={() => setField('contacts', [...draft.contacts, { name: '', role: '', phone: '' }])} className="rounded-lg border px-3 py-2 text-sm">+ הוסף איש קשר</button>}
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold">תמונות מתקנים</h3>
            {editing && (
              <label className="mb-3 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <Upload className="h-4 w-4" /> העלאת תמונות
                <input type="file" accept="image/*" multiple onChange={(event) => void uploadAssets(event)} className="sr-only" />
              </label>
            )}
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              {draft.asset_paths.map((path) => (
                <div key={path} className="relative">
                  {assetUrls[path] ? <a href={assetUrls[path]} target="_blank" rel="noreferrer"><Image src={assetUrls[path]} alt="תמונה מתיק האתר" width={400} height={280} unoptimized className="h-28 w-full rounded-lg object-cover" /></a> : <p className="p-3 text-xs text-slate-500">טוען תמונה…</p>}
                  {editing && <button type="button" onClick={() => setField('asset_paths', draft.asset_paths.filter((item) => item !== path))} className="absolute left-1 top-1 rounded bg-white/90 px-2 py-1 text-xs text-red-700">הסר</button>}
                </div>
              ))}
              {draft.asset_paths.length === 0 && <p className="text-sm text-slate-500">לא הועלו תמונות.</p>}
            </div>
          </section>

          <section className="rounded-lg border border-blue-100 bg-blue-50/50 p-3">
            <h3 className="mb-2 text-sm font-semibold">מיקום ואימות GPS</h3>
            {editing ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  <label className="text-xs">קו רוחב<input type="number" step="any" value={draft.latitude ?? ''} onChange={(event) => setField('latitude', event.target.value ? Number(event.target.value) : null)} className="mt-1 block w-full rounded border px-2 py-2" /></label>
                  <label className="text-xs">קו אורך<input type="number" step="any" value={draft.longitude ?? ''} onChange={(event) => setField('longitude', event.target.value ? Number(event.target.value) : null)} className="mt-1 block w-full rounded border px-2 py-2" /></label>
                </div>
                <label className="block text-xs">רדיוס מותר במטרים<input type="number" min="1" value={draft.geofence_radius_meters ?? 150} onChange={(event) => setField('geofence_radius_meters', Math.max(1, Number(event.target.value) || 150))} className="mt-1 block w-full rounded border px-2 py-2" /></label>
                <button type="button" onClick={captureLocation} className="inline-flex items-center gap-2 rounded-lg border border-blue-300 bg-white px-3 py-2 text-sm text-blue-800"><MapPin className="h-4 w-4" />דקור מיקום נוכחי שלי</button>
              </div>
            ) : (
              <p className="text-sm text-slate-700">
                {draft.latitude !== null && draft.longitude !== null ? `${draft.latitude}, ${draft.longitude}` : 'לא הוגדר מיקום'}
                {' · רדיוס מותר: '}{draft.geofence_radius_meters ?? 150} מטר
              </p>
            )}
          </section>

          {editing && <button type="submit" disabled={saving} className="w-full rounded-lg bg-blue-700 px-4 py-3 font-semibold text-white disabled:opacity-50">{saving ? 'שומר…' : 'שמור תיק אתר'}</button>}
        </form>
      </section>
    </div>
  );
}

const REMINDER_OFFSETS = [30, 60, 120, 180, 240] as const;
type ReminderOffset = (typeof REMINDER_OFFSETS)[number];
type ReminderMode = 'BEFORE_SHIFT' | 'DAY_BEFORE_FIXED';

interface ReminderSettings {
  reminder_enabled: boolean;
  reminder_mode: ReminderMode;
  reminder_offset_minutes: ReminderOffset;
  reminder_fixed_time: string;
  reminder_template: string;
}

const DEFAULT_REMINDER_TEMPLATE =
  'שלום {{name}}, תזכורת למשמרת {{shift}} באתר {{site}} בתאריך {{date}} בשעה {{start_time}}.';

function getReminderSettings(site: Site): ReminderSettings {
  return {
    reminder_enabled: site.reminder_enabled ?? false,
    reminder_mode: site.reminder_mode === 'DAY_BEFORE_FIXED' ? 'DAY_BEFORE_FIXED' : 'BEFORE_SHIFT',
    reminder_offset_minutes:
      REMINDER_OFFSETS.find((offset) => offset === site.reminder_offset_minutes) ?? 60,
    reminder_fixed_time: site.reminder_fixed_time?.slice(0, 5) ?? '20:00',
    reminder_template: site.reminder_template ?? DEFAULT_REMINDER_TEMPLATE,
  };
}

function ReminderSettingsPanel({
  site,
  onSave,
}: {
  site: Site;
  onSave: (siteId: string, settings: ReminderSettings) => Promise<string | null>;
}) {
  const [settings, setSettings] = useState(() => getReminderSettings(site));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saveError = await onSave(site.id, settings);
      if (saveError) setError(saveError);
    } catch (saveError) {
      setError(
        `שמירת הגדרות התזכורת נכשלה: ${
          saveError instanceof Error ? saveError.message : 'אירעה שגיאה לא צפויה.'
        }`
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className="mb-4 rounded-lg border border-green-200 bg-green-50/40">
      <summary className="cursor-pointer list-none px-3 py-2.5 text-sm font-semibold text-green-900">
        תזכורות משמרת בוואטסאפ
      </summary>
      <form onSubmit={save} className="space-y-3 border-t border-green-100 p-3">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
          <input
            type="checkbox"
            checked={settings.reminder_enabled}
            onChange={(event) =>
              setSettings((current) => ({ ...current, reminder_enabled: event.target.checked }))
            }
            className="h-4 w-4 accent-green-700"
          />
          הפעלת תזכורות אוטומטיות לאתר
        </label>

        <label className="block text-xs font-medium text-slate-700">
          תזמון התזכורת
          <select
            value={settings.reminder_mode}
            onChange={(event) => {
              const mode: ReminderMode =
                event.target.value === 'DAY_BEFORE_FIXED' ? 'DAY_BEFORE_FIXED' : 'BEFORE_SHIFT';
              setSettings((current) => ({ ...current, reminder_mode: mode }));
            }}
            className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="BEFORE_SHIFT">לפני תחילת המשמרת</option>
            <option value="DAY_BEFORE_FIXED">בשעה קבועה ביום שלפני</option>
          </select>
        </label>

        {settings.reminder_mode === 'BEFORE_SHIFT' ? (
          <label className="block text-xs font-medium text-slate-700">
            מרווח לפני תחילת המשמרת
            <select
              value={settings.reminder_offset_minutes}
              onChange={(event) => {
                const offset = REMINDER_OFFSETS.find(
                  (option) => option === Number(event.target.value)
                );
                if (offset) {
                  setSettings((current) => ({ ...current, reminder_offset_minutes: offset }));
                }
              }}
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {REMINDER_OFFSETS.map((offset) => (
                <option key={offset} value={offset}>
                  {offset} דקות
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="block text-xs font-medium text-slate-700">
            שעה ביום שלפני המשמרת
            <input
              type="time"
              value={settings.reminder_fixed_time}
              onChange={(event) =>
                setSettings((current) => ({
                  ...current,
                  reminder_fixed_time: event.target.value,
                }))
              }
              dir="ltr"
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-center text-sm tabular-nums"
            />
          </label>
        )}

        <label className="block text-xs font-medium text-slate-700">
          נוסח ההודעה
          <textarea
            value={settings.reminder_template}
            onChange={(event) =>
              setSettings((current) => ({ ...current, reminder_template: event.target.value }))
            }
            rows={3}
            maxLength={1000}
            className="mt-1 block w-full resize-y rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
          />
        </label>
        <p className="text-[11px] leading-relaxed text-slate-500">
          משתנים זמינים: <code>{'{{name}}'}</code>, <code>{'{{site}}'}</code>,{' '}
          <code>{'{{shift}}'}</code>, <code>{'{{date}}'}</code>, <code>{'{{start_time}}'}</code>.
        </p>
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={saving || !settings.reminder_template.trim()}
          className="rounded-md bg-green-700 px-3 py-2 text-xs font-semibold text-white hover:bg-green-800 disabled:cursor-wait disabled:opacity-50"
        >
          {saving ? 'שומר…' : 'שמור הגדרות תזכורת'}
        </button>
      </form>
    </details>
  );
}

export default function SitesPage() {
  const [sites, setSites] = useState<Site[]>([]);
  const [selectedDossier, setSelectedDossier] = useState<Site | null>(null);
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [siteName, setSiteName] = useState('');
  const [clientName, setClientName] = useState('');
  const [reqCerts, setReqCerts] = useState('');
  const [siteCertDrafts, setSiteCertDrafts] = useState<Record<string, string>>({});
  const [siteSaveError, setSiteSaveError] = useState<string | null>(null);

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
      const requestedSiteId =
        typeof window === 'undefined'
          ? null
          : new URLSearchParams(window.location.search).get('siteId');
      const requestedSite = sRes.data.find((site) => site.id === requestedSiteId);
      if (requestedSite) setSelectedDossier(requestedSite);
      if (sRes.data.length > 0 && !tplSiteId) setTplSiteId(sRes.data[0].id);
    }
    if (tRes.data) setTemplates(tRes.data);
  };

  useEffect(() => {
    load();
  }, []);

  const closeDossier = () => {
    setSelectedDossier(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('siteId');
    window.history.replaceState({}, '', url);
  };

  const getRequiredCertifications = (site: Site) =>
    site.required_certifications ?? site.required_certs ?? [];

  const saveSiteCertifications = async (site: Site, certifications: string[]) => {
    const normalized = [...new Set(certifications.map((name) => name.trim()).filter(Boolean))];
    setSiteSaveError(null);
    const { error } = await supabase
      .from('sites')
      .update({
        required_certifications: normalized,
        required_certs: normalized,
      })
      .eq('id', site.id);
    if (error) {
      setSiteSaveError(`עדכון דרישות הסף נכשל: ${error.message}`);
      return false;
    }

    setSites((current) =>
      current.map((item) =>
        item.id === site.id
          ? {
              ...item,
              required_certifications: normalized,
              required_certs: normalized,
            }
          : item
      )
    );
    return true;
  };

  const saveReminderSettings = async (
    siteId: string,
    settings: ReminderSettings
  ): Promise<string | null> => {
    const { error } = await supabase
      .from('sites')
      .update(settings)
      .eq('id', siteId);
    if (error) return `שמירת הגדרות התזכורת נכשלה: ${error.message}`;

    setSites((current) =>
      current.map((site) => (site.id === siteId ? { ...site, ...settings } : site))
    );
    return null;
  };

  const handleAddSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteName) return;
    const requiredCertifications = [...new Set(
      reqCerts.split(',').map((certification) => certification.trim()).filter(Boolean)
    )];
    setSiteSaveError(null);
    const { error } = await supabase.from('sites').insert({
      name: siteName,
      client_name: clientName,
      required_certifications: requiredCertifications,
      required_certs: requiredCertifications,
      is_active: true,
    });
    if (error) {
      setSiteSaveError(`יצירת האתר נכשלה: ${error.message}`);
      return;
    }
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
      {siteSaveError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {siteSaveError}
        </p>
      )}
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
            placeholder="שם המשמרת (למשל: בוקר / לילה)"
            value={tplName}
            onChange={(e) => setTplName(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm w-full"
            required
          />
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
            <div>
              <label className="text-xs text-slate-500">התחלה</label>
              <input
                type="time"
                dir="ltr"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="border rounded-lg px-2 py-1.5 text-sm text-center tabular-nums w-full"
              />
            </div>
            <div>
              <label className="text-xs text-slate-500">סיום</label>
              <input
                type="time"
                dir="ltr"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="border rounded-lg px-2 py-1.5 text-sm text-center tabular-nums w-full"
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
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-lg">{site.name}</h4>
                <p className="text-xs text-slate-500">
                  לקוח: {site.client_name || '—'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setSelectedDossier(site)} className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800">
                  תיק אתר / מנהל
                </button>
                <button
                  type="button"
                  aria-label={`מחיקת אתר ${site.name}`}
                  onClick={async () => {
                    await supabase.from('sites').delete().eq('id', site.id);
                    load();
                  }}
                  className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="mb-4 space-y-2 rounded-lg border border-amber-100 bg-amber-50/50 p-3">
              <p className="text-xs font-semibold text-slate-700">דרישות סף והסמכות נדרשות</p>
              <div className="flex flex-wrap gap-2">
                {getRequiredCertifications(site).length === 0 ? (
                  <span className="text-xs text-slate-500">לא הוגדרו דרישות סף.</span>
                ) : (
                  getRequiredCertifications(site).map((certification) => (
                    <span
                      key={certification}
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs text-slate-700 ring-1 ring-amber-200"
                    >
                      {certification}
                      <button
                        type="button"
                        onClick={() =>
                          void saveSiteCertifications(
                            site,
                            getRequiredCertifications(site).filter((item) => item !== certification)
                          )
                        }
                        aria-label={`הסרת דרישת ${certification} מאתר ${site.name}`}
                        className="rounded-full text-slate-400 hover:text-red-700"
                      >
                        ×
                      </button>
                    </span>
                  ))
                )}
              </div>
              <form
                className="flex gap-2"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const value = siteCertDrafts[site.id]?.trim();
                  if (!value || getRequiredCertifications(site).includes(value)) return;
                  const saved = await saveSiteCertifications(site, [
                    ...getRequiredCertifications(site),
                    value,
                  ]);
                  if (saved) {
                    setSiteCertDrafts((current) => ({ ...current, [site.id]: '' }));
                  }
                }}
              >
                <input
                  value={siteCertDrafts[site.id] ?? ''}
                  onChange={(event) =>
                    setSiteCertDrafts((current) => ({
                      ...current,
                      [site.id]: event.target.value,
                    }))
                  }
                  placeholder="הוסף דרישה (למשל: נשק ארגוני)"
                  aria-label={`הוספת דרישת הסמכה לאתר ${site.name}`}
                  className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={!siteCertDrafts[site.id]?.trim()}
                  className="inline-flex items-center gap-1 rounded-md bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  הוסף
                </button>
              </form>
            </div>
            <ReminderSettingsPanel
              key={site.id}
              site={site}
              onSave={saveReminderSettings}
            />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {templates
                .filter((t) => t.site_id === site.id)
                .map((t) => (
                  <div key={t.id} className="p-3 bg-slate-50 rounded-lg border text-xs flex justify-between items-center gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold">{t.name}</div>
                      <div className="text-slate-500 mt-1">
                        <span dir="ltr" className="inline-block tabular-nums">
                          {t.start_time.slice(0, 5)}–{t.end_time.slice(0, 5)}
                        </span>{' '}
                        ({t.duration_hours} ש׳)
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
      {selectedDossier && (
        <SiteDossier
          site={selectedDossier}
          onClose={closeDossier}
          onSaved={(updatedSite) => {
            setSites((current) => current.map((item) => item.id === updatedSite.id ? updatedSite : item));
            setSelectedDossier(updatedSite);
          }}
        />
      )}
    </div>
  );
}
