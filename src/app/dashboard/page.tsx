'use client';

import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import {
  Site,
  ShiftTemplate,
  Employee,
  Constraint,
  Assignment,
  buildShiftTimestamps,
  getShiftCategory,
  checkEmployeeEligibility,
  getWeeklyHours,
  normalizeAgendaPolicy,
} from '@/lib/scheduler';
import type { AgendaPolicy } from '@/lib/scheduler';
import {
  ChevronRight,
  ChevronLeft,
  Wand2,
  PlusCircle,
  CheckCircle2,
  AlertTriangle,
  Database,
  MessageCircle,
  Trash2,
  X,
  Sparkles,
  Send,
  RotateCcw,
} from 'lucide-react';

const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const DAY_INITIALS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function getAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) {
    throw new Error('יש להתחבר למערכת לפני הפעלת סוכן האג׳נדה.');
  }
  return data.session.access_token;
}

// dynamic client render

function getWeekDates(weekOffset: number): string[] {
  if (typeof window === 'undefined') {
    return ['2026-06-07', '2026-06-08', '2026-06-09', '2026-06-10', '2026-06-11', '2026-06-12', '2026-06-13'];
  }
  const now = new Date();
  const day = now.getDay();
  const sunday = new Date(now);
  sunday.setDate(now.getDate() - day + weekOffset * 7);

  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(sunday);
    d.setDate(sunday.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  });
}

function addDaysToDateStr(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split('T')[0];
}

export default function SchedulePage() {
  const [mounted, setMounted] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedMobileDayIdx, setSelectedMobileDayIdx] = useState(0);
  useEffect(() => {
    setSelectedMobileDayIdx(new Date().getDay());
    setMounted(true);
  }, []);
  const [sites, setSites] = useState<Site[]>([]);
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [constraints, setConstraints] = useState<Constraint[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [pulseNow, setPulseNow] = useState(0);
  const [reminderBusyIds, setReminderBusyIds] = useState<string[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<Assignment | null>(null);
  const [publishingSchedule, setPublishingSchedule] = useState(false);
  const [busySlotIds, setBusySlotIds] = useState<string[]>([]);
  const [sosBusySlotIds, setSosBusySlotIds] = useState<string[]>([]);
  const [agendaSiteId, setAgendaSiteId] = useState('');
  const [agendaText, setAgendaText] = useState('');
  const [savingAgenda, setSavingAgenda] = useState(false);
  const [quickEditRequest, setQuickEditRequest] = useState('');
  const [quickEditReply, setQuickEditReply] = useState<string | null>(null);
  const [adjustingSchedule, setAdjustingSchedule] = useState(false);
  const [autoScheduling, setAutoScheduling] = useState(false);

  const weekDates = getWeekDates(weekOffset);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 5000);
  };

  const fetchAll = useCallback(async (background = false) => {
    const currentWeek = getWeekDates(weekOffset);
    const startStr = addDaysToDateStr(currentWeek[0], -14);
    const endStr = addDaysToDateStr(currentWeek[6], 14);
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const operationalStart = addDaysToDateStr(todayStr, -7);
    const operationalEnd = addDaysToDateStr(todayStr, 2);
    const assignmentStart = startStr < operationalStart ? startStr : operationalStart;
    const assignmentEnd = endStr > operationalEnd ? endStr : operationalEnd;
    if (!background) setLoading(true);
    try {
      const [sRes, tRes, eRes, cRes, aRes] = await Promise.all([
        supabase.from('sites').select('*').eq('is_active', true),
        supabase.from('shift_templates').select('*'),
        supabase.from('employees').select('*').eq('is_active', true),
        supabase.from('constraints').select('*').gte('date', startStr).lte('date', endStr),
        supabase
          .from('assignments')
          .select('*')
          .gte('date', assignmentStart)
          .lte('date', assignmentEnd),
      ]);
      const errors = [sRes.error, tRes.error, eRes.error, cRes.error, aRes.error].filter(Boolean);
      if (errors.length > 0) {
        console.error('Failed to fetch dashboard data:', errors);
        setToast('טעינת נתוני לוח המשמרות נכשלה. נסה לרענן.');
        return;
      }

      setSites(sRes.data ?? []);
      setAgendaSiteId((current) =>
        current && sRes.data?.some((site) => site.id === current)
          ? current
          : sRes.data?.[0]?.id ?? ''
      );
      setTemplates(tRes.data ?? []);
      setEmployees(eRes.data ?? []);
      setConstraints(cRes.data ?? []);
      setAssignments(aRes.data ?? []);
    } catch (error) {
      console.error('Failed to fetch dashboard data:', error);
      setToast('טעינת נתוני לוח המשמרות נכשלה. נסה לרענן.');
    } finally {
      if (!background) setLoading(false);
    }
  }, [weekOffset]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    const timer = window.setInterval(() => setPulseNow(Date.now()), 15_000);
    let realtimeRefresh: number | undefined;
    const channel = supabase
      .channel('operations-pulse-assignments')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'assignments' },
        () => {
          if (realtimeRefresh !== undefined) window.clearTimeout(realtimeRefresh);
          realtimeRefresh = window.setTimeout(() => {
            realtimeRefresh = undefined;
            void fetchAll(true);
          }, 800);
        }
      )
      .subscribe();
    const refresh = window.setInterval(() => void fetchAll(true), 60_000);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(refresh);
      if (realtimeRefresh !== undefined) window.clearTimeout(realtimeRefresh);
      void supabase.removeChannel(channel);
    };
  }, [fetchAll]);

  const weekAssignments = assignments.filter((a) => weekDates.includes(a.date));
  const activeEmployeeIds = new Set(
    assignments
      .filter(
        (assignment) =>
          (assignment.actual_start_at || assignment.actual_start) &&
          !(assignment.actual_end_at || assignment.actual_end) &&
          assignment.employee_id
      )
      .map((assignment) => assignment.employee_id as string)
  );
  const lateAssignments = assignments.filter(
    (assignment) =>
      pulseNow > 0 &&
      assignment.status === 'PUBLISHED' &&
      Boolean(assignment.employee_id) &&
      !(assignment.actual_start_at || assignment.actual_start) &&
      Date.parse(assignment.planned_start) < pulseNow - 10 * 60_000
  );
  const unstaffedUpcoming = assignments.filter((assignment) => {
    const plannedStart = Date.parse(assignment.planned_start);
    return (
      pulseNow > 0 &&
      plannedStart >= pulseNow &&
      plannedStart <= pulseNow + 24 * 60 * 60_000 &&
      (!assignment.employee_id || assignment.status === 'OPEN_HOLE')
    );
  });
  const agendaSite = sites.find((site) => site.id === agendaSiteId);
  const activeAgendaPolicy = normalizeAgendaPolicy(agendaSite?.agenda_policy);

  const handleUpdateAgenda = async () => {
    if (!agendaSite || !agendaText.trim()) {
      showToast('יש לבחור אתר ולתאר את אג׳נדת השיבוץ.');
      return;
    }

    setSavingAgenda(true);
    try {
      const accessToken = await getAccessToken();
      const response = await fetch('/api/ai/agenda', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: 'parse_policy',
          policyText: agendaText,
          employees: employees.map((employee) => ({ id: employee.id, name: employee.full_name })),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.policy) {
        throw new Error(result.error || 'תרגום האג׳נדה נכשל.');
      }

      const policy: AgendaPolicy = normalizeAgendaPolicy(result.policy);
      const { error } = await supabase
        .from('sites')
        .update({ agenda_policy: policy })
        .eq('id', agendaSite.id)
        .select('id')
        .single();
      if (error) throw error;

      setSites((current) =>
        current.map((site) => (site.id === agendaSite.id ? { ...site, agenda_policy: policy } : site))
      );
      showToast(`האג׳נדה נשמרה עבור ${agendaSite.name}.`);
    } catch (error) {
      showToast(
        `עדכון האג׳נדה נכשל: ${
          error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.'
        }`
      );
    } finally {
      setSavingAgenda(false);
    }
  };

  const handleResetAgenda = async () => {
    if (!agendaSite) return;
    setSavingAgenda(true);
    try {
      const { error } = await supabase
        .from('sites')
        .update({ agenda_policy: null })
        .eq('id', agendaSite.id)
        .select('id')
        .single();
      if (error) throw error;
      setSites((current) =>
        current.map((site) =>
          site.id === agendaSite.id ? { ...site, agenda_policy: null } : site
        )
      );
      setAgendaText('');
      showToast(`האג׳נדה של ${agendaSite.name} אופסה.`);
    } catch (error) {
      showToast(
        `איפוס האג׳נדה נכשל: ${
          error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.'
        }`
      );
    } finally {
      setSavingAgenda(false);
    }
  };

  const handleSeedDemo = async () => {
    const { data: existingSites } = await supabase.from('sites').select('id');
    if (existingSites && existingSites.length > 0) {
      showToast('כבר קיימים אתרים במערכת. מחק נתונים קיימים אם ברצונך לטעון מחדש.');
      return;
    }

    const { data: createdSites } = await supabase
      .from('sites')
      .insert([
        { name: 'מגדלי המשרדים - ת״א', client_name: 'קבוצת עזריאלי', required_certifications: ['נשק ארגוני'], required_certs: ['נשק ארגוני'], is_active: true },
        { name: 'מרלו״ג מודיעין', client_name: 'לוגיסטיקה בע״מ', required_certifications: [], required_certs: [], is_active: true },
        { name: 'מתחם ביטחוני - פ״ת', client_name: 'תעשיות ביטחוניות', required_certifications: ['נשק ארגוני', 'סיווג'], required_certs: ['נשק ארגוני', 'סיווג'], is_active: true },
      ])
      .select();

    if (!createdSites || createdSites.length < 3) return;
    const [s1, s2, s3] = createdSites;

    await supabase.from('shift_templates').insert([
      { site_id: s1.id, name: 'בוקר', days_of_week: [0, 1, 2, 3, 4], start_time: '07:00', end_time: '15:00', duration_hours: 8, required_headcount: 1 },
      { site_id: s1.id, name: 'ערב', days_of_week: [0, 1, 2, 3, 4], start_time: '15:00', end_time: '23:00', duration_hours: 8, required_headcount: 1 },
      { site_id: s2.id, name: 'לילה כפול', days_of_week: [0, 1, 2, 3, 4, 5, 6], start_time: '22:00', end_time: '08:00', duration_hours: 10, required_headcount: 2 },
      { site_id: s2.id, name: 'בוקר', days_of_week: [0, 1, 2, 3, 4], start_time: '08:00', end_time: '16:00', duration_hours: 8, required_headcount: 1 },
      { site_id: s3.id, name: 'יום 12 ש׳', days_of_week: [0, 1, 2, 3, 4, 5, 6], start_time: '06:00', end_time: '18:00', duration_hours: 12, required_headcount: 1 },
    ]);

    const soon = new Date();
    soon.setDate(soon.getDate() + 12);
    const future = new Date();
    future.setFullYear(future.getFullYear() + 1);
    const soonStr = soon.toISOString().split('T')[0];
    const futureStr = future.toISOString().split('T')[0];

    const demoEmployees = [
      { full_name: 'דניאל כהן', phone: '972501111111', hourly_rate: 45, max_weekly_hours: 42, certifications: [{ name: 'נשק ארגוני', expires_at: futureStr }, { name: 'סיווג', expires_at: futureStr }], cert_expiry_date: futureStr, blocked_site_ids: [] },
      { full_name: 'עומר לוי', phone: '972502222222', hourly_rate: 44, max_weekly_hours: 42, certifications: [{ name: 'נשק ארגוני', expires_at: futureStr }, { name: 'סיווג', expires_at: futureStr }], cert_expiry_date: futureStr, blocked_site_ids: [s1.id] },
      { full_name: 'איתי מזרחי', phone: '972503333333', hourly_rate: 42, max_weekly_hours: 42, certifications: [{ name: 'נשק ארגוני', expires_at: soonStr }], cert_expiry_date: soonStr, blocked_site_ids: [] },
      { full_name: 'יובל אברהם', phone: '972504444444', hourly_rate: 40, max_weekly_hours: 42, certifications: [], cert_expiry_date: null, blocked_site_ids: [] },
      { full_name: 'נועה פרץ', phone: '972505555555', hourly_rate: 45, max_weekly_hours: 42, certifications: [{ name: 'נשק ארגוני', expires_at: futureStr }, { name: 'סיווג', expires_at: futureStr }], cert_expiry_date: futureStr, blocked_site_ids: [] },
      { full_name: 'רועי ביטון', phone: '972506666666', hourly_rate: 41, max_weekly_hours: 42, certifications: [{ name: 'נשק ארגוני', expires_at: futureStr }], cert_expiry_date: futureStr, blocked_site_ids: [] },
      { full_name: 'אלון גולן', phone: '972507777777', hourly_rate: 40, max_weekly_hours: 42, certifications: [], cert_expiry_date: null, blocked_site_ids: [] },
      { full_name: 'מאיה שפירא', phone: '972508888888', hourly_rate: 46, max_weekly_hours: 42, certifications: [{ name: 'נשק ארגוני', expires_at: futureStr }, { name: 'סיווג', expires_at: futureStr }], cert_expiry_date: futureStr, blocked_site_ids: [] },
      { full_name: 'גיא חדד', phone: '972509999999', hourly_rate: 40, max_weekly_hours: 42, certifications: [], cert_expiry_date: null, blocked_site_ids: [] },
      { full_name: 'תומר אוחיון', phone: '972521111111', hourly_rate: 43, max_weekly_hours: 42, certifications: [{ name: 'נשק ארגוני', expires_at: futureStr }], cert_expiry_date: futureStr, blocked_site_ids: [] },
    ];

    const { data: createdEmps } = await supabase.from('employees').insert(demoEmployees).select();

    if (createdEmps && createdEmps.length >= 4) {
      await supabase.from('constraints').insert([
        { employee_id: createdEmps[0].id, date: weekDates[1], shift_type: 'ALL_DAY', status: 'UNAVAILABLE', source: 'WHATSAPP', notes: 'לימודים' },
        { employee_id: createdEmps[1].id, date: weekDates[2], shift_type: 'MORNING', status: 'UNAVAILABLE', source: 'WHATSAPP', notes: 'סידורים' },
        { employee_id: createdEmps[2].id, date: weekDates[3], shift_type: 'NIGHT', status: 'UNAVAILABLE', source: 'MANUAL', notes: 'אירוע משפחתי' },
        { employee_id: createdEmps[3].id, date: weekDates[0], shift_type: 'ALL_DAY', status: 'UNAVAILABLE', source: 'WHATSAPP', notes: 'מילואים' },
      ]);
    }

    showToast('נתוני הדמה נטענו בהצלחה!');
    fetchAll();
  };

  const handleGenerateEmptyWeek = async () => {
    const newRows: Partial<Assignment>[] = [];

    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
      const dateStr = weekDates[dayIdx];
      for (const tpl of templates) {
        if (!tpl.days_of_week.includes(dayIdx)) continue;
        const existingCount = weekAssignments.filter(
          (a) => a.template_id === tpl.id && a.date === dateStr
        ).length;

        const needed = (tpl.required_headcount || 1) - existingCount;
        for (let k = 0; k < needed; k++) {
          const { planned_start, planned_end } = buildShiftTimestamps(dateStr, tpl.start_time, tpl.end_time);
          newRows.push({
            site_id: tpl.site_id,
            template_id: tpl.id,
            employee_id: null,
            date: dateStr,
            planned_start,
            planned_end,
            status: 'OPEN_HOLE',
          });
        }
      }
    }

    if (newRows.length === 0) {
      showToast('כל המשמרות לשבוע זה כבר נוצרו.');
      return;
    }

    await supabase.from('assignments').insert(newRows);
    showToast(`נוצרו ${newRows.length} משבצות משמרת לשבוע הנבחר.`);
    fetchAll();
  };

  const handleAddExtraSlot = async (template: ShiftTemplate, date: string) => {
    const actionId = `${template.id}:${date}`;
    if (busySlotIds.includes(actionId)) return;

    setBusySlotIds((current) => [...current, actionId]);
    try {
      const { planned_start, planned_end } = buildShiftTimestamps(
        date,
        template.start_time,
        template.end_time
      );
      const { error } = await supabase.from('assignments').insert({
        site_id: template.site_id,
        template_id: template.id,
        employee_id: null,
        date,
        planned_start,
        planned_end,
        status: 'OPEN_HOLE',
      });
      if (error) throw error;

      showToast('נוסף תקן פתוח לתאריך ולתבנית שנבחרו.');
      await fetchAll();
    } catch (error) {
      showToast(
        `הוספת התקן נכשלה: ${error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.'}`
      );
    } finally {
      setBusySlotIds((current) => current.filter((id) => id !== actionId));
    }
  };

  const handleDeleteOpenSlot = async (slot: Assignment) => {
    if (slot.employee_id || busySlotIds.includes(slot.id)) return;

    setBusySlotIds((current) => [...current, slot.id]);
    try {
      const { data, error } = await supabase
        .from('assignments')
        .delete()
        .eq('id', slot.id)
        .is('employee_id', null)
        .select('id');
      if (error) throw error;
      if (!data?.length) {
        showToast('המשבצת כבר אינה פתוחה ולא נמחקה.');
      } else {
        showToast('המשבצת הפתוחה נמחקה.');
      }
      await fetchAll();
    } catch (error) {
      showToast(
        `מחיקת המשבצת נכשלה: ${error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.'}`
      );
    } finally {
      setBusySlotIds((current) => current.filter((id) => id !== slot.id));
    }
  };

  const handleAutoSchedule = async () => {
    setAutoScheduling(true);
    try {
      const accessToken = await getAccessToken();
      const response = await fetch('/api/schedule/auto-generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ weekStart: weekDates[0], weekEnd: weekDates[6] }),
      });
      const result: unknown = await response.json();
      if (
        !isRecord(result) ||
        !response.ok ||
        result.success !== true ||
        typeof result.filled !== 'number' ||
        typeof result.open !== 'number'
      ) {
        throw new Error(
          isRecord(result) && typeof result.error === 'string'
            ? result.error
            : 'השיבוץ האוטומטי נכשל.'
        );
      }

      showToast(
        `שובצו ${result.filled} משמרות אוטומטית, נותרו ${result.open} משמרות ללא מועמד פנוי.`
      );
      await fetchAll();
    } catch (error) {
      showToast(
        `השיבוץ האוטומטי נכשל: ${
          error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.'
        }`
      );
      await fetchAll();
    } finally {
      setAutoScheduling(false);
    }
  };

  const handleQuickScheduleEdit = async () => {
    if (!quickEditRequest.trim()) {
      showToast('יש לתאר את השינוי המבוקש בסידור.');
      return;
    }

    setAdjustingSchedule(true);
    setQuickEditReply(null);
    try {
      const scheduleForAI = weekAssignments.map((assignment) => {
        const template = templates.find((candidate) => candidate.id === assignment.template_id);
        const site = sites.find((candidate) => candidate.id === assignment.site_id);
        if (!template || !site) {
          throw new Error(`לא נמצאו פרטי אתר או תבנית עבור ${assignment.date}.`);
        }
        return {
          id: assignment.id,
          employee_id: assignment.employee_id,
          date: assignment.date,
          weekday: DAY_NAMES[new Date(`${assignment.date}T12:00:00.000Z`).getUTCDay()],
          site_id: assignment.site_id,
          site_name: site.name,
          template_id: assignment.template_id,
          template_name: template.name,
          shift_type: getShiftCategory(template.start_time),
          planned_start: assignment.planned_start,
          planned_end: assignment.planned_end,
        };
      });
      const accessToken = await getAccessToken();
      const response = await fetch('/api/ai/agenda', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: 'adjust_schedule',
          requestText: quickEditRequest,
          employees: employees.map((employee) => ({ id: employee.id, name: employee.full_name })),
          assignments: scheduleForAI,
          constraints: constraints
            .filter((constraint) => weekDates.includes(constraint.date))
            .map(({ employee_id, date, shift_type, status }) => ({
              employee_id,
              date,
              shift_type,
              status,
            })),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success || !Array.isArray(result.updates)) {
        throw new Error(result.error || 'הסוכן לא הצליח להציע עדכון תקין.');
      }

      const updatedIds = new Set<string>();
      for (const update of result.updates) {
        if (
          !update ||
          typeof update.assignment_id !== 'string' ||
          typeof update.employee_id !== 'string' ||
          !weekAssignments.some((assignment) => assignment.id === update.assignment_id) ||
          !employees.some((employee) => employee.id === update.employee_id) ||
          updatedIds.has(update.assignment_id)
        ) {
          throw new Error('הסוכן החזיר מזהי עובד או משמרת שאינם תקינים.');
        }
        updatedIds.add(update.assignment_id);
      }

      const writes = await Promise.all(
        result.updates.map((update: { assignment_id: string; employee_id: string }) =>
          supabase
            .from('assignments')
            .update({ employee_id: update.employee_id, status: 'DRAFT' })
            .eq('id', update.assignment_id)
            .select('id')
            .single()
        )
      );
      const failedWrite = writes.find((write) => write.error || !write.data);
      if (failedWrite) {
        await fetchAll();
        throw new Error(
          `חלק מהשינויים עלולים להישמר: ${
            failedWrite.error?.message ?? 'עדכון משמרת לא אושר במסד הנתונים.'
          }`
        );
      }

      setQuickEditReply(
        typeof result.reply === 'string' ? result.reply : 'השינוי הוחל בסידור.'
      );
      setQuickEditRequest('');
      showToast(`הסוכן עדכן ${result.updates.length} משמרות בסידור.`);
      await fetchAll();
    } catch (error) {
      showToast(
        `עריכת הסידור נכשלה: ${
          error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.'
        }`
      );
      await fetchAll();
    } finally {
      setAdjustingSchedule(false);
    }
  };

  const handlePublishWeek = async () => {
    setPublishingSchedule(true);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) {
        throw new Error('יש להתחבר למערכת לפני פרסום הסידור.');
      }

      const response = await fetch('/api/schedule/publish-notify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ weekStart: weekDates[0], weekEnd: weekDates[6] }),
      });
      const result: unknown = await response.json();
      if (!isRecord(result)) throw new Error('תשובת שרת לא תקינה.');
      if (!response.ok || result.success !== true) {
        if (result.published === true) {
          await fetchAll();
          showToast(
            typeof result.error === 'string'
              ? result.error
              : 'הסידור פורסם אך שליחת הודעות WhatsApp נכשלה.'
          );
          return;
        }
        throw new Error(typeof result.error === 'string' ? result.error : 'פרסום הסידור נכשל.');
      }

      const count = typeof result.count === 'number' ? result.count : 0;
      await fetchAll();
      showToast(`הסידור פורסם ונשלח בוואטסאפ ל-${count} עובדים.`);
    } catch (error) {
      showToast(
        `פרסום הסידור נכשל: ${
          error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.'
        }`
      );
    } finally {
      setPublishingSchedule(false);
    }
  };

  const handleClearDrafts = async () => {
    const drafts = weekAssignments.filter((a) => a.status === 'DRAFT');
    if (drafts.length === 0) return;
    const { error } = await supabase
      .from('assignments')
      .update({ employee_id: null, status: 'OPEN_HOLE' })
      .in('id', drafts.map((d) => d.id))
      .eq('status', 'DRAFT');
    if (error) {
      showToast(`ניקוי הטיוטות נכשל: ${error.message}`);
      return;
    }
    showToast('הטיוטות נוקו.');
    await fetchAll();
  };

  const handleAssignEmployee = async (slotId: string, employeeId: string | null) => {
    const slot = assignments.find((assignment) => assignment.id === slotId);
    if (!slot) {
      showToast('המשמרת כבר אינה קיימת בלוח.');
      return;
    }

    if (employeeId) {
      const employee = employees.find((candidate) => candidate.id === employeeId);
      const site = sites.find((candidate) => candidate.id === slot.site_id);
      const template = templates.find((candidate) => candidate.id === slot.template_id);
      if (!employee) {
        showToast('העובד שנבחר אינו זמין לשיבוץ.');
        return;
      }
      const eligibility = checkEmployeeEligibility(
        employee,
        site,
        slot.planned_start,
        slot.planned_end,
        slot.date,
        template ? getShiftCategory(template.start_time) : 'MORNING',
        assignments,
        constraints,
        slot.id
      );
      if (!eligibility.eligible) {
        showToast(eligibility.reasons.join(' • '));
        return;
      }
    }

    const { error } = await supabase
      .from('assignments')
      .update({
        employee_id: employeeId,
        status: employeeId ? 'DRAFT' : 'OPEN_HOLE',
      })
      .eq('id', slotId)
      .is('actual_start_at', null)
      .is('actual_start', null)
      .select('id')
      .single();
    if (error) {
      showToast(`עדכון השיבוץ נכשל: ${error.message}`);
      return;
    }
    setSelectedSlot(null);
    await fetchAll();
  };

  const handleSosBroadcast = async (
    slot: Assignment | null,
    siteId: string,
    date: string,
    templateId: string
  ) => {
    const busyId = slot?.id ?? `${siteId}:${date}:${templateId}`;
    if (sosBusySlotIds.includes(busyId)) return;
    setSosBusySlotIds((current) => [...current, busyId]);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        showToast('יש להתחבר מחדש למערכת');
        return;
      }

      const response = await fetch('/api/sos/broadcast', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          assignment_id: slot?.id || null,
          site_id: siteId,
          date,
          shift_template_id: templateId,
        }),
      });
      const data: unknown = await response.json();
      if (!isRecord(data)) {
        await fetchAll();
        showToast('השרת החזיר תשובה לא תקינה לבקשת הבלת״ם.');
        return;
      }
      if (!response.ok || data.success !== true) {
        await fetchAll();
        const errorMessage =
          typeof data.error === 'string'
            ? data.error
            : 'לא ניתן לשלוח בקשת בלת״ם.';
        const details = typeof data.details === 'string' ? ` (${data.details})` : '';
        showToast(
          `${errorMessage}${details}`
        );
        return;
      }

      const count = typeof data.count === 'number' ? data.count : 0;
      showToast(`בקשת בלת״ם נשלחה ל-${count} מועמדים כשירים.`);
      await fetchAll();
    } catch (error) {
      showToast(
        `שליחת בקשת הבלת״ם נכשלה: ${
          error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.'
        }`
      );
    } finally {
      setSosBusySlotIds((current) => current.filter((id) => id !== busyId));
    }
  };

  const handleSendLateReminder = async (assignmentId: string) => {
    if (reminderBusyIds.includes(assignmentId)) return;
    setReminderBusyIds((current) => [...current, assignmentId]);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('יש להתחבר מחדש למערכת.');

      const response = await fetch('/api/operations/reminders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ assignment_id: assignmentId }),
      });
      const result: unknown = await response.json();
      if (!isRecord(result) || !response.ok || result.success !== true) {
        throw new Error(
          isRecord(result) && typeof result.error === 'string'
            ? result.error
            : 'שליחת תזכורת WhatsApp נכשלה.'
        );
      }
      showToast('תזכורת WhatsApp נשלחה לעובד.');
    } catch (error) {
      showToast(
        `שליחת התזכורת נכשלה: ${
          error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.'
        }`
      );
    } finally {
      setReminderBusyIds((current) => current.filter((id) => id !== assignmentId));
    }
  };

  // KPIs
  const totalSlots = weekAssignments.length;
  const filledSlots = weekAssignments.filter((a) => a.employee_id).length;
  const openHoles = totalSlots - filledSlots;

  const restViolationsCount = weekAssignments.filter((a) => {
    if (!a.employee_id) return false;
    const emp = employees.find((e) => e.id === a.employee_id);
    const site = sites.find((s) => s.id === a.site_id);
    const tpl = templates.find((t) => t.id === a.template_id);
    if (!emp) return false;
    const res = checkEmployeeEligibility(
      emp,
      site,
      a.planned_start,
      a.planned_end,
      a.date,
      tpl ? getShiftCategory(tpl.start_time) : 'MORNING',
      assignments,
      constraints,
      a.id
    );
    return res.hasRestOrOverlapIssue;
  }).length;
  const mobileDayTemplates = sites.flatMap((site) =>
    templates
      .filter((template) => template.site_id === site.id && template.days_of_week.includes(selectedMobileDayIdx))
      .map((template) => ({ site, template }))
  );

  if (!mounted) return <div className="p-8 text-slate-500">טוען לוח משמרות...</div>;

  return (
    <div className="space-y-6">
      {toast && (
        <div className="fixed bottom-20 left-6 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-lg z-50 text-sm font-medium border border-slate-700 md:bottom-6">
          {toast}
        </div>
      )}

      {!loading && (sites.length === 0 || employees.length === 0) && (
        <section className="space-y-4 rounded-xl border border-blue-200 bg-blue-50 p-4 sm:p-6">
          <div>
            <h2 className="text-lg font-bold text-blue-950">מתחילים לעבוד עם ShiftFlow</h2>
            <p className="mt-1 text-sm text-blue-900">השלימו את שלושת השלבים כדי ליצור סידור עבודה ראשון.</p>
            <a href="/onboarding" className="mt-3 inline-flex rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">
              התחילו באשף הקמה מהירה (3 דקות)
            </a>
          </div>
          <ol className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <li className={`rounded-lg border bg-white p-3 ${sites.length ? 'border-emerald-200' : 'border-blue-200'}`}>
              <span className="font-semibold">1. הקמת אתר ראשון ותיק אתר</span>
              <p className="mt-1 text-xs text-slate-600">{sites.length ? `${sites.length} אתרים הוגדרו` : 'הגדירו כתובת, נהלים ומיקום GPS.'}</p>
              <a href="/sites" className="mt-2 inline-block text-sm font-semibold text-blue-700 underline">ניהול אתרים</a>
            </li>
            <li className={`rounded-lg border bg-white p-3 ${employees.length ? 'border-emerald-200' : 'border-blue-200'}`}>
              <span className="font-semibold">2. הוספת עובדים</span>
              <p className="mt-1 text-xs text-slate-600">{employees.length ? `${employees.length} עובדים פעילים` : 'הוסיפו עובדים ופרטי קשר.'}</p>
              <a href="/employees" className="mt-2 inline-block text-sm font-semibold text-blue-700 underline">ניהול עובדים</a>
            </li>
            <li className="rounded-lg border border-blue-200 bg-white p-3">
              <span className="font-semibold">3. יצירת סידור שבועי</span>
              <p className="mt-1 text-xs text-slate-600">הגדירו תבניות משמרת, ואז ייצרו ושבצו את השבוע.</p>
              <a href="/sites" className="mt-2 inline-block text-sm font-semibold text-blue-700 underline">הגדרת תבניות משמרת</a>
            </li>
          </ol>
        </section>
      )}

      <section
        aria-label="דופק תפעולי חי"
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        dir="rtl"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">דופק תפעולי חי</h2>
            <p className="text-xs text-slate-500">מתעדכן בזמן אמת ובמרווחי רענון קצרים</p>
          </div>
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
            {activeEmployeeIds.size} עובדים במשמרת
          </span>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className={`rounded-lg border p-4 ${lateAssignments.length ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
            <h3 className={`font-semibold ${lateAssignments.length ? 'text-red-900' : 'text-slate-800'}`}>
              איחורים ללא החתמת כניסה: {lateAssignments.length}
            </h3>
            {lateAssignments.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">אין כרגע התראות איחור.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {lateAssignments.map((assignment) => {
                  const employee = employees.find((item) => item.id === assignment.employee_id);
                  const site = sites.find((item) => item.id === assignment.site_id);
                  const template = templates.find((item) => item.id === assignment.template_id);
                  return (
                    <li
                      key={assignment.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-red-200 pt-2"
                    >
                      <span className="text-sm text-red-900">
                        {employee?.full_name ?? 'עובד לא ידוע'} · {site?.name ?? 'אתר'} · {template?.name ?? 'משמרת'}
                        <span className="block text-xs text-red-700">
                          התחילה {new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(assignment.planned_start))}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSendLateReminder(assignment.id)}
                        disabled={reminderBusyIds.includes(assignment.id)}
                        className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-50"
                      >
                        <MessageCircle className="h-4 w-4" />
                        {reminderBusyIds.includes(assignment.id) ? 'שולח…' : 'שלח תזכורת וואטסאפ'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
            <h3 className="font-semibold text-amber-950">
              משמרות לא מאוישות ב-24 השעות הקרובות: {unstaffedUpcoming.length}
            </h3>
            {unstaffedUpcoming.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm text-amber-900">
                {unstaffedUpcoming.slice(0, 5).map((assignment) => {
                  const site = sites.find((item) => item.id === assignment.site_id);
                  const template = templates.find((item) => item.id === assignment.template_id);
                  return (
                    <li key={assignment.id}>
                      {site?.name ?? 'אתר'} · {template?.name ?? 'משמרת'} ·{' '}
                      {new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(assignment.planned_start))}
                    </li>
                  );
                })}
                {unstaffedUpcoming.length > 5 && (
                  <li className="font-medium">ועוד {unstaffedUpcoming.length - 5} משמרות…</li>
                )}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex w-full items-center justify-between gap-2 md:w-auto md:justify-start md:gap-3">
          <button
            onClick={() => setWeekOffset((w) => w - 1)}
            className="shrink-0 p-2 rounded-lg border border-slate-200 hover:bg-slate-100"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1 text-center md:min-w-[200px] md:flex-none">
            <h2 className="text-lg font-bold">
              שבוע {weekDates[0].slice(5)} עד {weekDates[6].slice(5)}
            </h2>
            <p className="text-xs text-slate-500">
              {weekOffset === 0 ? 'השבוע הנוכחי' : weekOffset > 0 ? `בעוד ${weekOffset} שבועות` : `לפני ${Math.abs(weekOffset)} שבועות`}
            </p>
          </div>
          <button
            onClick={() => setWeekOffset((w) => w + 1)}
            className="shrink-0 p-2 rounded-lg border border-slate-200 hover:bg-slate-100"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sites.length === 0 && (
            <button
              onClick={handleSeedDemo}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 text-sm font-semibold"
            >
              <Database className="w-4 h-4" />
              טען נתוני דמה לבדיקה
            </button>
          )}
          <button
            onClick={handleGenerateEmptyWeek}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium"
          >
            <PlusCircle className="w-4 h-4 text-slate-600" />
            ייצר משמרות ריקות לשבוע
          </button>
          <button
            onClick={handleClearDrafts}
            className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 text-sm"
          >
            <Trash2 className="w-4 h-4" />
            נקה טיוטות
          </button>
          <button
            onClick={handleAutoSchedule}
            disabled={autoScheduling || loading}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 text-sm font-semibold shadow-sm disabled:cursor-wait disabled:opacity-50"
          >
            <Wand2 className="w-4 h-4" />
            {autoScheduling ? 'משבץ…' : 'שבץ אוטומטית (AI)'}
          </button>
          <button
            onClick={handlePublishWeek}
            disabled={publishingSchedule || loading}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 text-sm font-semibold shadow-sm disabled:cursor-wait disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            {publishingSchedule ? 'מפרסם ושולח…' : 'פרסם סידור'}
          </button>
        </div>
      </div>

      <section className="space-y-4 rounded-xl border border-violet-200 bg-white p-5 shadow-sm" dir="rtl">
        <div className="flex items-start gap-3">
          <span className="rounded-lg bg-violet-100 p-2 text-violet-700">
            <Sparkles className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-bold text-slate-900">סוכן אג׳נדה לשיבוץ</h2>
            <p className="mt-1 text-sm text-slate-500">
              תאר את מדיניות השיבוץ של האתר; ה-AI יתרגם אותה לכללים שהמנוע מפעיל באופן דטרמיניסטי.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-[minmax(12rem,1fr)_2fr]">
          <label className="text-sm font-medium text-slate-700">
            אתר
            <select
              value={agendaSiteId}
              onChange={(event) => setAgendaSiteId(event.target.value)}
              disabled={sites.length === 0}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
            >
              {sites.length === 0 && <option value="">אין אתרים פעילים</option>}
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            אג׳נדת השיבוץ
            <textarea
              value={agendaText}
              onChange={(event) => setAgendaText(event.target.value)}
              maxLength={5000}
              rows={3}
              placeholder="תאר את אג׳נדת השיבוץ שלך לאתר זה..."
              className="mt-1 block w-full resize-y rounded-lg border border-slate-300 px-3 py-2 font-normal"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleUpdateAgenda()}
            disabled={!agendaSiteId || savingAgenda || !agendaText.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-violet-700 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {savingAgenda ? 'מעדכן אג׳נדה…' : 'עדכן אג׳נדה עם AI'}
          </button>
          <button
            type="button"
            onClick={() => void handleResetAgenda()}
            disabled={!agendaSite?.agenda_policy || savingAgenda}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" />
            איפוס
          </button>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold text-slate-600">כללים פעילים באתר</p>
          {activeAgendaPolicy.tags.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {activeAgendaPolicy.tags.map((tag, index) => (
                <span
                  key={`${tag}-${index}`}
                  className="rounded-full bg-violet-50 px-3 py-1 text-xs font-medium text-violet-800 ring-1 ring-violet-200"
                >
                  {tag}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">אין כללים פעילים. מנוע השיבוץ משתמש בערכי ברירת המחדל.</p>
          )}
        </div>
      </section>

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs text-slate-500">סה״כ תקני משמרות</p>
          <p className="text-2xl font-bold mt-1">{totalSlots}</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs text-slate-500">משמרות מאוישות</p>
          <p className="text-2xl font-bold text-emerald-600 mt-1">{filledSlots}</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs text-slate-500">חורים פתוחים</p>
          <p className={`text-2xl font-bold mt-1 ${openHoles > 0 ? 'text-red-600' : 'text-slate-700'}`}>
            {openHoles}
          </p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <p className="text-xs text-slate-500">חריגות מנוחה / כפילויות</p>
          <p className={`text-2xl font-bold mt-1 ${restViolationsCount > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
            {restViolationsCount}
          </p>
        </div>
      </div>

      {/* Schedule Grid */}
      {loading ? (
        <div className="text-center py-12 text-slate-500">טוען נתונים...</div>
      ) : sites.length === 0 ? (
        <div className="bg-white p-12 rounded-xl border border-slate-200 text-center space-y-3">
          <p className="text-lg font-semibold">עדיין אין אתרים במערכת</p>
          <p className="text-sm text-slate-500">לחץ על &quot;טען נתוני דמה לבדיקה&quot; למעלה כדי להתחיל תוך שנייה.</p>
        </div>
      ) : (
        <>
          <div className="space-y-4 md:hidden">
            <div className="grid grid-cols-7 gap-1 w-full">
              {weekDates.map((dateStr, dayIdx) => {
                const hasOpenSlot = weekAssignments.some(
                  (assignment) => assignment.date === dateStr && assignment.status === 'OPEN_HOLE'
                );
                const isSelected = selectedMobileDayIdx === dayIdx;
                return (
                  <button
                    key={dateStr}
                    type="button"
                    onClick={() => setSelectedMobileDayIdx(dayIdx)}
                    aria-pressed={isSelected}
                    className={`min-w-0 flex min-h-[56px] flex-col items-center justify-center py-2 px-0.5 rounded-xl border transition ${
                      isSelected
                        ? 'border-blue-600 bg-blue-600 font-semibold text-white'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <span className="text-sm">{DAY_INITIALS[dayIdx]}</span>
                    <span className={`text-[11px] font-bold ${isSelected ? 'text-blue-100' : 'text-slate-500'}`}>
                      {dateStr.slice(5).split('-').reverse().join('/')}
                    </span>
                    {hasOpenSlot && <span className="mt-1 w-1.5 h-1.5 rounded-full bg-red-500" aria-label="יש משמרת פתוחה" />}
                  </button>
                );
              })}
            </div>

            {mobileDayTemplates.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-5 text-center text-sm text-slate-500">
                אין תבניות משמרת פעילות ביום זה.
              </div>
            ) : (
              mobileDayTemplates.map(({ site, template }) => {
                const dateStr = weekDates[selectedMobileDayIdx];
                const cellSlots = weekAssignments.filter(
                  (assignment) => assignment.template_id === template.id && assignment.date === dateStr
                );
                const hasMissingSlots = cellSlots.length < (template.required_headcount || 1);
                const uncreatedSlotBusyId = `${site.id}:${dateStr}:${template.id}`;

                return (
                  <section key={template.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="border-b border-slate-100 pb-2">
                      <h3 className="font-bold text-slate-900">{site.name}</h3>
                      <p className="mt-1 text-sm font-medium text-blue-700">{template.name}</p>
                      <p className="text-xs text-slate-500">
                        <span dir="ltr" className="inline-block tabular-nums">
                          {template.start_time}–{template.end_time}
                        </span>{' '}
                        · תקן: {template.required_headcount} עובדים
                      </p>
                    </div>

                    {cellSlots.length === 0 && (
                      <p className="text-center text-sm text-slate-400">לא יוצרו משמרות</p>
                    )}
                    {cellSlots.map((slot) => {
                      const employee = employees.find((candidate) => candidate.id === slot.employee_id);
                      const check = employee
                        ? checkEmployeeEligibility(
                            employee,
                            site,
                            slot.planned_start,
                            slot.planned_end,
                            slot.date,
                            getShiftCategory(template.start_time),
                            assignments,
                            constraints,
                            slot.id
                          )
                        : null;
                      const isViolation = check && !check.eligible;

                      return (
                        <div key={slot.id} className="space-y-2 rounded-lg border border-slate-100 p-3">
                          <div className="flex items-start gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedSlot(slot)}
                              title={isViolation ? check.reasons.join(' | ') : undefined}
                              className={`min-h-[44px] min-w-0 flex-1 rounded-lg border p-3 text-right text-sm ${
                                !employee
                                  ? 'border-dashed border-red-400 bg-red-50 text-red-700'
                                  : isViolation
                                    ? 'border-2 border-red-600 bg-red-50 font-semibold text-red-900'
                                    : slot.status === 'PUBLISHED'
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                                      : 'border-blue-200 bg-blue-50 text-blue-950'
                              }`}
                            >
                              <span className="flex items-center justify-between gap-2">
                                <span className="truncate">
                                  {employee ? employee.full_name : 'משמרת פתוחה'}
                                  {employee && slot.status === 'PUBLISHED' ? ' · פורסמה' : ''}
                                </span>
                                {isViolation && <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />}
                              </span>
                              {isViolation && (
                                <span className="mt-1 block text-xs text-red-600">
                                  {check.reasons[0]}
                                </span>
                              )}
                            </button>
                            {!slot.employee_id && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteOpenSlot(slot)}
                                disabled={busySlotIds.includes(slot.id)}
                                aria-label={`מחיקת משבצת פתוחה של ${template.name} בתאריך ${dateStr}`}
                                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-500 hover:bg-red-100 hover:text-red-700 disabled:opacity-40"
                              >
                                ×
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleSosBroadcast(slot, site.id, dateStr, template.id)}
                            disabled={sosBusySlotIds.includes(slot.id)}
                            className="min-h-[44px] w-full rounded-lg border border-orange-200 px-3 py-2 text-sm font-medium text-orange-800 hover:bg-orange-50 disabled:cursor-wait disabled:opacity-50"
                          >
                            {sosBusySlotIds.includes(slot.id) ? 'מאתר מועמדים…' : 'מצא מחליף (בלת״ם)'}
                          </button>
                        </div>
                      );
                    })}

                    {hasMissingSlots && (
                      <button
                        type="button"
                        onClick={() => void handleSosBroadcast(null, site.id, dateStr, template.id)}
                        disabled={sosBusySlotIds.includes(uncreatedSlotBusyId)}
                        className="min-h-[44px] w-full rounded-lg border border-dashed border-orange-300 px-3 py-2 text-sm font-medium text-orange-800 hover:bg-orange-50 disabled:cursor-wait disabled:opacity-50"
                      >
                        {sosBusySlotIds.includes(uncreatedSlotBusyId)
                          ? 'מאתר מועמדים…'
                          : 'מצא מחליף למשבצת חסרה (בלת״ם)'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleAddExtraSlot(template, dateStr)}
                      disabled={busySlotIds.includes(`${template.id}:${dateStr}`)}
                      className="min-h-[44px] w-full rounded-lg border border-dashed border-blue-300 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:cursor-wait disabled:opacity-50"
                    >
                      + הוסף תקן
                    </button>
                  </section>
                );
              })
            )}
          </div>

        <div className="hidden bg-white rounded-xl border border-slate-200 shadow-sm md:block">
          <div className="w-full overflow-x-auto touch-pan-x">
          <table className="w-full border-collapse min-w-[1000px]">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-200 text-right">
                <th className="p-3 font-semibold text-sm w-48 border-l border-slate-200">אתר / משמרת</th>
                {weekDates.map((d, idx) => (
                  <th key={d} className="p-3 font-semibold text-sm border-l border-slate-200 text-center">
                    <div>יום {DAY_NAMES[idx]}</div>
                    <div className="text-xs font-normal text-slate-500">{d.slice(5)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sites.map((site) => {
                const siteTemplates = templates.filter((t) => t.site_id === site.id);
                return siteTemplates.map((tpl, tIdx) => (
                  <tr key={tpl.id} className="border-b border-slate-200 hover:bg-slate-50/50">
                    <td className="p-3 border-l border-slate-200 align-top bg-slate-50/70">
                      {tIdx === 0 && (
                        <div className="font-bold text-sm text-slate-900 mb-1">{site.name}</div>
                      )}
                      <div className="text-xs font-medium text-blue-700">{tpl.name}</div>
                      <div className="text-[11px] text-slate-500">תקן: {tpl.required_headcount} עובדים</div>
                    </td>
                    {weekDates.map((dateStr, dayIdx) => {
                      const isActiveDay = tpl.days_of_week.includes(dayIdx);
                      const cellSlots = weekAssignments.filter(
                        (a) => a.template_id === tpl.id && a.date === dateStr
                      );
                      const hasMissingSlots = cellSlots.length < (tpl.required_headcount || 1);
                      const uncreatedSlotBusyId = `${site.id}:${dateStr}:${tpl.id}`;

                      return (
                        <td key={dateStr} className="p-2 border-l border-slate-200 align-top min-w-[130px]">
                          {!isActiveDay ? (
                            <div className="text-center text-xs text-slate-300 py-4">—</div>
                          ) : (
                            <div className="space-y-1.5">
                              {cellSlots.length === 0 && (
                                <div className="text-center text-[11px] text-slate-400 py-2">
                                  לא יוצרו משמרות
                                </div>
                              )}
                              {cellSlots.map((slot) => {
                                const emp = employees.find((e) => e.id === slot.employee_id);
                                const check = emp
                                  ? checkEmployeeEligibility(
                                      emp,
                                      site,
                                      slot.planned_start,
                                      slot.planned_end,
                                      slot.date,
                                      getShiftCategory(tpl.start_time),
                                      assignments,
                                      constraints,
                                      slot.id
                                    )
                                  : null;

                                const isViolation = check && !check.eligible;

                                return (
                                  <div key={slot.id} className="space-y-1">
                                    <div className="flex items-start gap-1">
                                      <button
                                        onClick={() => setSelectedSlot(slot)}
                                        title={isViolation ? check.reasons.join(' | ') : undefined}
                                        className={`min-w-0 flex-1 text-right p-2 rounded-lg text-xs transition border ${
                                          !emp
                                            ? 'border-dashed border-red-400 bg-red-50/50 text-red-700 hover:bg-red-100/60'
                                            : isViolation
                                              ? 'border-2 border-red-600 bg-red-50 text-red-900 font-bold'
                                              : slot.status === 'PUBLISHED'
                                                ? 'border-emerald-300 bg-emerald-50 text-emerald-950 font-medium'
                                                : 'border-blue-200 bg-blue-50 text-blue-950 font-medium'
                                        }`}
                                      >
                                        {!emp ? (
                                          <span>+ משמרת פתוחה</span>
                                        ) : (
                                          <div className="flex items-center justify-between gap-1">
                                            <span className="truncate">{emp.full_name}</span>
                                            {isViolation && <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />}
                                          </div>
                                        )}
                                        {isViolation && (
                                          <div className="text-[10px] text-red-600 mt-1 leading-tight">
                                            {check.reasons[0]}
                                          </div>
                                        )}
                                      </button>
                                      {!slot.employee_id && (
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteOpenSlot(slot)}
                                          disabled={busySlotIds.includes(slot.id)}
                                          aria-label={`מחיקת משבצת פתוחה של ${tpl.name} בתאריך ${dateStr}`}
                                          title="מחיקת משבצת פתוחה"
                                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-red-100 hover:text-red-700 disabled:opacity-40"
                                        >
                                          ×
                                        </button>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => void handleSosBroadcast(slot, site.id, dateStr, tpl.id)}
                                      disabled={sosBusySlotIds.includes(slot.id)}
                                      className="w-full rounded-md border border-orange-200 px-2 py-1 text-[10px] font-medium text-orange-800 hover:bg-orange-50 disabled:cursor-wait disabled:opacity-50"
                                    >
                                      {sosBusySlotIds.includes(slot.id)
                                        ? 'מאתר מועמדים…'
                                        : 'מצא מחליף (בלת״ם)'}
                                    </button>
                                  </div>
                                );
                              })}
                              {hasMissingSlots && (
                                <button
                                  type="button"
                                  onClick={() => void handleSosBroadcast(null, site.id, dateStr, tpl.id)}
                                  disabled={sosBusySlotIds.includes(uncreatedSlotBusyId)}
                                  className="w-full rounded-md border border-dashed border-orange-300 px-2 py-1 text-[10px] font-medium text-orange-800 hover:bg-orange-50 disabled:cursor-wait disabled:opacity-50"
                                >
                                  {sosBusySlotIds.includes(uncreatedSlotBusyId)
                                    ? 'מאתר מועמדים…'
                                    : 'מצא מחליף למשבצת חסרה (בלת״ם)'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleAddExtraSlot(tpl, dateStr)}
                                disabled={busySlotIds.includes(`${tpl.id}:${dateStr}`)}
                                className="w-full rounded-md border border-dashed border-blue-300 px-2 py-1.5 text-[11px] font-medium text-blue-700 hover:bg-blue-50 disabled:cursor-wait disabled:opacity-50"
                              >
                                + הוסף תקן
                              </button>
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ));
              })}
            </tbody>
          </table>
          </div>
        </div>
        </>
      )}

      <section className="space-y-4 rounded-xl border border-sky-200 bg-white p-5 shadow-sm" dir="rtl">
        <div>
          <h2 className="font-bold text-slate-900">עריכה מהירה בשיחה</h2>
          <p className="mt-1 text-sm text-slate-500">
            בקש שינוי בסידור בשפה חופשית. כל עדכון נבדק מול אילוצי אי-זמינות, כפילויות ומנוחה.
          </p>
        </div>
        <label className="block text-sm font-medium text-slate-700">
          מה לשנות בסידור השבועי?
          <textarea
            value={quickEditRequest}
            onChange={(event) => setQuickEditRequest(event.target.value)}
            maxLength={2000}
            rows={2}
            placeholder="למשל: תחליף בין יוסי לעידו בחמישי בערב"
            className="mt-1 block w-full resize-y rounded-lg border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleQuickScheduleEdit()}
            disabled={adjustingSchedule || loading || !quickEditRequest.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {adjustingSchedule ? 'בודק ומעדכן…' : 'שלח בקשת שינוי'}
          </button>
          {quickEditReply && (
            <p role="status" className="text-sm text-slate-700">
              {quickEditReply}
            </p>
          )}
        </div>
      </section>

      {/* Assignment Modal */}
      {selectedSlot && (() => {
        const site = sites.find((s) => s.id === selectedSlot.site_id);
        const tpl = templates.find((t) => t.id === selectedSlot.template_id);
        const category = tpl ? getShiftCategory(tpl.start_time) : 'MORNING';

        const evaluated = employees
          .map((emp) => ({
            emp,
            hours: getWeeklyHours(emp.id, weekAssignments),
            check: checkEmployeeEligibility(
              emp,
              site,
              selectedSlot.planned_start,
              selectedSlot.planned_end,
              selectedSlot.date,
              category,
              assignments,
              constraints,
              selectedSlot.id
            ),
          }))
          .sort((a, b) => {
            if (a.check.eligible !== b.check.eligible) return a.check.eligible ? -1 : 1;
            return a.hours - b.hours;
          });

        return (
          <div className="fixed inset-0 flex items-end justify-center bg-black/50 p-4 z-50 sm:items-center">
            <div className="flex w-full max-w-lg max-h-[90dvh] flex-col overflow-y-auto space-y-4 rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl sm:p-6">
              <div className="flex items-center justify-between border-b pb-3">
                <div>
                  <h3 className="font-bold text-lg">שיבוץ עובד למשמרת</h3>
                  <p className="text-xs text-slate-500">
                    {site?.name} • {tpl?.name} • {selectedSlot.date}
                  </p>
                </div>
                <button onClick={() => setSelectedSlot(null)} className="p-1 hover:bg-slate-100 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {selectedSlot.employee_id && (
                <div className="flex flex-wrap gap-2">
                  <a href={`/sites?siteId=${encodeURIComponent(selectedSlot.site_id)}`} className="rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50">
                    תיק אתר
                  </a>
                  {selectedSlot.checkin_token && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(`${window.location.origin}/checkin/${selectedSlot.checkin_token}`);
                          showToast('קישור החתמת GPS הועתק.');
                        } catch (error) {
                          showToast(`העתקת הקישור נכשלה: ${error instanceof Error ? error.message : 'בדוק את הרשאת הלוח בדפדפן.'}`);
                        }
                      }}
                      className="rounded-lg border border-emerald-200 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      העתק קישור החתמת GPS לעובד
                    </button>
                  )}
                  <button
                    onClick={() => handleAssignEmployee(selectedSlot.id, null)}
                    className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    פנה משמרת (החזר לסטטוס חור פתוח)
                  </button>
                </div>
              )}

              <div className="min-w-0 space-y-2 pl-1">
                {evaluated.map(({ emp, hours, check }) => (
                  <div
                    key={emp.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      check.eligible ? 'border-slate-200 bg-white' : 'border-red-200 bg-red-50/40'
                    }`}
                  >
                    <div>
                      <div className="font-semibold text-sm flex items-center gap-2">
                        {emp.full_name}
                        <span className="text-xs font-normal text-slate-500">
                          ({hours.toFixed(0)} / {emp.max_weekly_hours} שעות השבוע)
                        </span>
                      </div>
                      {!check.eligible && (
                        <div className="text-xs text-red-600 font-medium mt-1 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          {check.reasons.join(' • ')}
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => handleAssignEmployee(selectedSlot.id, emp.id)}
                      disabled={!check.eligible}
                      title={!check.eligible ? check.reasons.join(' | ') : undefined}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 disabled:cursor-not-allowed disabled:opacity-50 ${
                        check.eligible
                          ? 'bg-blue-600 text-white hover:bg-blue-700'
                          : 'bg-slate-300 text-slate-600'
                      }`}
                    >
                      {check.eligible ? 'שבץ' : check.reasons.some((reason) => reason.includes('רישיון') || reason.includes('הסמכה')) ? 'חסר רישיון / פג תוקף' : 'לא כשיר'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
