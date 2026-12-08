'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Assignment, Employee, Site } from '@/lib/scheduler';
import { calculateShiftPayroll, type PayrollShiftResult } from '@/lib/payroll';
import type { SpecialRateDay } from '@/lib/israeli-holidays';
import { supabase } from '@/lib/supabase';
import {
  AlertCircle,
  Banknote,
  Calendar,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';

interface ActualTimeInput {
  start: string;
  end: string;
}

interface EmployeeSummary {
  employee: Employee;
  shifts: Assignment[];
  totalHours: number;
  plannedHours: number;
  actualHours: number;
  overtimeHours: number;
  shabbatHours: number;
  grossPay: number;
}

interface SpecialRateForm {
  date: string;
  name: string;
  rateMultiplier: string;
  siteId: string;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'אירעה שגיאה לא צפויה.';
}

function toLocalDateTimeInput(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function formatDate(value: string): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  return new Intl.DateTimeFormat('he-IL', { dateStyle: 'medium' }).format(date);
}

function formatTime(value: string): string {
  return new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit' }).format(
    new Date(value)
  );
}

function actualStart(assignment: Assignment): string | null {
  return assignment.actual_start_at || assignment.actual_start || null;
}

function actualEnd(assignment: Assignment): string | null {
  return assignment.actual_end_at || assignment.actual_end || null;
}

function durationHours(start: string, end: string): number {
  const duration = (Date.parse(end) - Date.parse(start)) / 3_600_000;
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function hasActualDeviation(assignment: Assignment): boolean {
  const start = actualStart(assignment);
  const end = actualEnd(assignment);
  if (!start && !end) return false;
  if (!start || !end) return true;
  return (
    Math.abs(Date.parse(start) - Date.parse(assignment.planned_start)) > 5 * 60_000 ||
    Math.abs(Date.parse(end) - Date.parse(assignment.planned_end)) > 5 * 60_000
  );
}

function csvCell(value: string | number): string {
  return `"${String(value).replaceAll('"', '""')}"`;
}

export default function PayrollPage() {
  const [loading, setLoading] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);
  const [sites, setSites] = useState<Site[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [specialRateDays, setSpecialRateDays] = useState<SpecialRateDay[]>([]);
  const [specialRatePanelOpen, setSpecialRatePanelOpen] = useState(false);
  const [specialRateForm, setSpecialRateForm] = useState<SpecialRateForm>({
    date: '',
    name: '',
    rateMultiplier: '1.5',
    siteId: 'ALL',
  });
  const [savingSpecialRate, setSavingSpecialRate] = useState(false);
  const [deletingSpecialRateIds, setDeletingSpecialRateIds] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const { start: startDate, end: endDate } = dateRange;
  const [selectedSiteId, setSelectedSiteId] = useState('ALL');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('ALL');
  const [expandedEmployeeId, setExpandedEmployeeId] = useState<string | null>(null);
  const [editActuals, setEditActuals] = useState<Record<string, ActualTimeInput>>({});
  const [savingIds, setSavingIds] = useState<string[]>([]);
  const [approving, setApproving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const lastDay = new Date(year, now.getMonth() + 1, 0).getDate();
    // The browser's current month is only available after prerendering.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDateRange({
      start: `${year}-${month}-01`,
      end: `${year}-${month}-${String(lastDay).padStart(2, '0')}`,
    });
  }, []);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    if (!startDate || !endDate) return;
    let active = true;
    Promise.all([
      supabase.from('sites').select('*').order('name'),
      supabase.from('employees').select('*').order('full_name'),
      supabase.from('assignments').select('*').gte('date', startDate).lte('date', endDate),
      supabase.from('special_rate_days').select('*').order('date'),
    ])
      .then(([sitesResult, employeesResult, assignmentsResult, specialRateDaysResult]) => {
        if (sitesResult.error) throw sitesResult.error;
        if (employeesResult.error) throw employeesResult.error;
        if (assignmentsResult.error) throw assignmentsResult.error;
        if (specialRateDaysResult.error) throw specialRateDaysResult.error;
        if (!active) return;

        setSites(sitesResult.data ?? []);
        setEmployees(employeesResult.data ?? []);
        setAssignments(assignmentsResult.data ?? []);
        setSpecialRateDays(specialRateDaysResult.data ?? []);
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = `טעינת נתוני השכר נכשלה: ${getErrorMessage(error)}`;
        setLoadError(message);
        showToast(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [startDate, endDate, reloadToken]);

  const filteredAssignments = useMemo(
    () =>
      assignments.filter(
        (assignment) =>
          assignment.employee_id &&
          (selectedSiteId === 'ALL' || assignment.site_id === selectedSiteId) &&
          (selectedEmployeeId === 'ALL' || assignment.employee_id === selectedEmployeeId)
      ),
    [assignments, selectedSiteId, selectedEmployeeId]
  );

  const payrollByAssignment = useMemo(() => {
    const payrolls = new Map<string, PayrollShiftResult>();
    for (const assignment of filteredAssignments) {
      if (!assignment.employee_id) continue;
      if (!actualStart(assignment) && !assignment.is_approved_by_manager) continue;
      const employee = employees.find((candidate) => candidate.id === assignment.employee_id);
      if (!employee) {
        console.error(`Employee missing for payroll assignment ${assignment.id}.`);
        continue;
      }
      try {
        payrolls.set(
          assignment.id,
          calculateShiftPayroll(assignment, employee.hourly_rate, specialRateDays)
        );
      } catch (error) {
        console.error(`Failed to calculate payroll for assignment ${assignment.id}:`, error);
      }
    }
    return payrolls;
  }, [filteredAssignments, employees, specialRateDays]);

  const employeeSummaries = useMemo(() => {
    const summaries = new Map<string, EmployeeSummary>();
    for (const assignment of filteredAssignments) {
      if (!assignment.employee_id) continue;
      const employee = employees.find((candidate) => candidate.id === assignment.employee_id);
      const payroll = payrollByAssignment.get(assignment.id);
      if (!employee || !payroll) continue;

      let summary = summaries.get(employee.id);
      if (!summary) {
        summary = {
          employee,
          shifts: [],
          totalHours: 0,
          plannedHours: 0,
          actualHours: 0,
          overtimeHours: 0,
          shabbatHours: 0,
          grossPay: 0,
        };
        summaries.set(employee.id, summary);
      }

      summary.shifts.push(assignment);
      summary.totalHours += payroll.total_hours;
      summary.plannedHours += durationHours(assignment.planned_start, assignment.planned_end);
      const start = actualStart(assignment);
      const end = actualEnd(assignment);
      if (start && end) summary.actualHours += durationHours(start, end);
      summary.overtimeHours += payroll.overtime_hours_total;
      summary.shabbatHours +=
        payroll.shabbat_hours_150 + payroll.shabbat_hours_175 + payroll.shabbat_hours_200;
      summary.grossPay += payroll.gross_pay;
    }
    return Array.from(summaries.values());
  }, [filteredAssignments, employees, payrollByAssignment]);

  const totals = useMemo(
    () => ({
      hours: employeeSummaries.reduce((sum, summary) => sum + summary.totalHours, 0),
      overtime: employeeSummaries.reduce((sum, summary) => sum + summary.overtimeHours, 0),
      gross: employeeSummaries.reduce((sum, summary) => sum + summary.grossPay, 0),
      shifts: filteredAssignments.length,
    }),
    [employeeSummaries, filteredAssignments]
  );

  const updateActualInput = (assignmentId: string, field: keyof ActualTimeInput, value: string) => {
    setEditActuals((current) => ({
      ...current,
      [assignmentId]: {
        start: current[assignmentId]?.start ?? '',
        end: current[assignmentId]?.end ?? '',
        [field]: value,
      },
    }));
  };

  const toggleEmployee = (summary: EmployeeSummary) => {
    if (expandedEmployeeId === summary.employee.id) {
      setExpandedEmployeeId(null);
      return;
    }

    setExpandedEmployeeId(summary.employee.id);
    setEditActuals((current) => {
      const next = { ...current };
      for (const assignment of summary.shifts) {
        next[assignment.id] ??= {
          start: toLocalDateTimeInput(actualStart(assignment) || assignment.planned_start),
          end: toLocalDateTimeInput(actualEnd(assignment) || assignment.planned_end),
        };
      }
      return next;
    });
  };

  const handleApproveExceptions = async () => {
    const targets = filteredAssignments.filter(
      (assignment) =>
        hasActualDeviation(assignment) && !assignment.is_approved_by_manager
    );
    if (targets.length === 0) {
      showToast('כל החריגות במשמרות המסוננות כבר אושרו.');
      return;
    }

    setApproving(true);
    try {
      const results = await Promise.all(
        targets.map((assignment) =>
          supabase
            .from('assignments')
            .update({ is_approved_by_manager: true })
            .eq('id', assignment.id)
        )
      );
      const failed = results.find((result) => result.error);
      if (failed?.error) throw failed.error;

      showToast(`אושרו חריגות עבור ${targets.length} משמרות.`);
      setLoading(true);
      setReloadToken((token) => token + 1);
    } catch (error) {
      showToast(`עדכון השעות נכשל: ${getErrorMessage(error)}`);
    } finally {
      setApproving(false);
    }
  };

  const handleSaveActuals = async (assignmentId: string) => {
    const values = editActuals[assignmentId];
    if (!values?.start || !values.end) {
      showToast('יש להזין שעת התחלה ושעת סיום.');
      return;
    }

    const start = new Date(values.start);
    const end = new Date(values.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
      showToast('טווח השעות אינו תקין: שעת הסיום חייבת להיות אחרי שעת ההתחלה.');
      return;
    }

    setSavingIds((current) => [...current, assignmentId]);
    try {
      const { error } = await supabase
        .from('assignments')
        .update({
          actual_start_at: start.toISOString(),
          actual_end_at: end.toISOString(),
          actual_start: start.toISOString(),
          actual_end: end.toISOString(),
        })
        .eq('id', assignmentId);
      if (error) throw error;

      showToast('השעות בפועל נשמרו בהצלחה.');
      setLoading(true);
      setReloadToken((token) => token + 1);
    } catch (error) {
      showToast(`שמירת השעות נכשלה: ${getErrorMessage(error)}`);
    } finally {
      setSavingIds((current) => current.filter((id) => id !== assignmentId));
    }
  };

  const handleAddSpecialRateDay = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const date = specialRateForm.date || startDate;
    const name = specialRateForm.name.trim();
    const rateMultiplier = Number(specialRateForm.rateMultiplier);
    if (!date || !name || ![1.25, 1.5, 2].includes(rateMultiplier)) {
      showToast('יש להזין תאריך, שם ומקדם תעריף תקין.');
      return;
    }

    setSavingSpecialRate(true);
    try {
      const { data, error } = await supabase
        .from('special_rate_days')
        .insert({
          date,
          name,
          rate_multiplier: rateMultiplier,
          site_id: specialRateForm.siteId === 'ALL' ? null : specialRateForm.siteId,
        })
        .select('*')
        .single();
      if (error) throw error;
      if (!data) throw new Error('השרת לא החזיר את היום המיוחד שנשמר.');

      setSpecialRateDays((current) =>
        [...current, data as SpecialRateDay].sort((a, b) => a.date.localeCompare(b.date))
      );
      setSpecialRateForm((current) => ({ ...current, name: '', date: '' }));
      showToast('היום המיוחד נשמר והתווסף לחישוב השכר.');
    } catch (error) {
      showToast(`שמירת היום המיוחד נכשלה: ${getErrorMessage(error)}`);
    } finally {
      setSavingSpecialRate(false);
    }
  };

  const handleDeleteSpecialRateDay = async (specialRateDay: SpecialRateDay) => {
    setDeletingSpecialRateIds((current) => [...current, specialRateDay.id]);
    try {
      const { error } = await supabase
        .from('special_rate_days')
        .delete()
        .eq('id', specialRateDay.id);
      if (error) throw error;
      setSpecialRateDays((current) =>
        current.filter((day) => day.id !== specialRateDay.id)
      );
      showToast(`היום המיוחד "${specialRateDay.name}" נמחק.`);
    } catch (error) {
      showToast(`מחיקת היום המיוחד נכשלה: ${getErrorMessage(error)}`);
    } finally {
      setDeletingSpecialRateIds((current) =>
        current.filter((id) => id !== specialRateDay.id)
      );
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'שם עובד',
      'תעריף שעתי (₪)',
      'תאריך משמרת',
      'אתר',
      'אימות נוכחות',
      'סה״כ שעות',
      'שעות 100%',
      'שעות 125%',
      'שעות 150%',
      'שבת 150%',
      'שבת 175%',
      'שבת 200%',
      'חג / יום מיוחד',
      'שכר ברוטו (₪)',
    ];
    const rows = filteredAssignments.flatMap((assignment) => {
      const employee = employees.find((candidate) => candidate.id === assignment.employee_id);
      const payroll = payrollByAssignment.get(assignment.id);
      if (!employee || !payroll) return [];
      const siteName = sites.find((site) => site.id === assignment.site_id)?.name ?? '—';
      return [
        [
          employee.full_name,
          employee.hourly_rate,
          assignment.date,
          siteName,
          actualStart(assignment) &&
          actualEnd(assignment) &&
          assignment.checkin_latitude !== null &&
          (assignment.checkout_lat ?? assignment.checkout_latitude) !== null
            ? 'אומת ב-GPS'
            : actualStart(assignment) && actualEnd(assignment)
              ? 'שעות בפועל (ידני)'
              : 'לפי תכנון',
          payroll.total_hours,
          payroll.regular_hours_100,
          payroll.overtime_hours_125,
          payroll.overtime_hours_150,
          payroll.shabbat_hours_150,
          payroll.shabbat_hours_175,
          payroll.shabbat_hours_200,
          payroll.rate_reasons
            .filter((reason) => reason.startsWith('חג:') || reason.startsWith('יום מיוחד:'))
            .join('; '),
          payroll.gross_pay,
        ],
      ];
    });

    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `payroll_${startDate}_to_${endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('דוח השכר יוצא בהצלחה כקובץ CSV.');
  };

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS' }).format(value);

  return (
    <section className="mx-auto max-w-7xl space-y-6" dir="rtl">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">דוחות ושכר</h1>
          <p className="mt-2 text-sm text-slate-500">
            חישוב שעות רגילות, נוספות ושבת לפי דיווחי המשמרות.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCSV}
          disabled={loading || filteredAssignments.length === 0}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          ייצוא לאקסל (CSV)
        </button>
      </header>

      <section className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-2 xl:grid-cols-4" aria-label="סינון דוח שכר">
        <label className="text-sm font-medium text-slate-700">
          <span className="mb-1.5 flex items-center gap-2">
            <Calendar className="h-4 w-4 text-slate-400" />
            מתאריך
          </span>
          <input
            type="date"
            value={startDate}
            max={endDate}
            onChange={(event) => {
              setLoading(true);
              setLoadError(null);
              setDateRange((range) => ({ ...range, start: event.target.value }));
            }}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          <span className="mb-1.5 block">עד תאריך</span>
          <input
            type="date"
            value={endDate}
            min={startDate}
            onChange={(event) => {
              setLoading(true);
              setLoadError(null);
              setDateRange((range) => ({ ...range, end: event.target.value }));
            }}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          <span className="mb-1.5 block">אתר</span>
          <select
            value={selectedSiteId}
            onChange={(event) => setSelectedSiteId(event.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal"
          >
            <option value="ALL">כל האתרים</option>
            {sites.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          <span className="mb-1.5 block">עובד</span>
          <select
            value={selectedEmployeeId}
            onChange={(event) => setSelectedEmployeeId(event.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal"
          >
            <option value="ALL">כל העובדים</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.full_name}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setSpecialRatePanelOpen((open) => !open)}
          aria-expanded={specialRatePanelOpen}
          className="flex w-full items-center justify-between px-5 py-4 text-right hover:bg-slate-50"
        >
          <span>
            <span className="block font-semibold text-slate-900">
              ימים מיוחדים ותעריפים מוגברים
            </span>
            <span className="mt-1 block text-xs text-slate-500">
              הוספה וניהול של תאריכים עם תעריף מיוחד
            </span>
          </span>
          {specialRatePanelOpen ? (
            <ChevronUp className="h-5 w-5 text-slate-500" />
          ) : (
            <ChevronDown className="h-5 w-5 text-slate-500" />
          )}
        </button>

        {specialRatePanelOpen && (
          <div className="space-y-5 border-t border-slate-200 p-5">
            <form
              onSubmit={handleAddSpecialRateDay}
              className="grid gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1.5fr_1fr_1.5fr_auto]"
            >
              <label className="text-xs font-medium text-slate-600">
                תאריך
                <input
                  type="date"
                  value={specialRateForm.date || startDate}
                  onChange={(event) =>
                    setSpecialRateForm((current) => ({ ...current, date: event.target.value }))
                  }
                  required
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                שם היום המיוחד
                <input
                  type="text"
                  value={specialRateForm.name}
                  onChange={(event) =>
                    setSpecialRateForm((current) => ({ ...current, name: event.target.value }))
                  }
                  placeholder="למשל: פורים או סילבסטר"
                  required
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                מקדם תעריף
                <select
                  value={specialRateForm.rateMultiplier}
                  onChange={(event) =>
                    setSpecialRateForm((current) => ({
                      ...current,
                      rateMultiplier: event.target.value,
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                >
                  <option value="1.25">1.25× (125%)</option>
                  <option value="1.5">1.50× (150%)</option>
                  <option value="2">2.00× (200%)</option>
                </select>
              </label>
              <label className="text-xs font-medium text-slate-600">
                שיוך לאתר
                <select
                  value={specialRateForm.siteId}
                  onChange={(event) =>
                    setSpecialRateForm((current) => ({ ...current, siteId: event.target.value }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                >
                  <option value="ALL">כל האתרים</option>
                  {sites.map((site) => (
                    <option key={site.id} value={site.id}>
                      {site.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                disabled={savingSpecialRate}
                className="mt-auto inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-wait disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {savingSpecialRate ? 'שומר…' : 'הוסף יום'}
              </button>
            </form>

            {specialRateDays.length === 0 ? (
              <p className="text-sm text-slate-500">אין ימים מיוחדים שהוגדרו.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {specialRateDays.map((specialRateDay) => (
                  <li
                    key={specialRateDay.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      <span className="font-medium text-slate-800">
                        {formatDate(specialRateDay.date)}
                      </span>
                      <span className="text-slate-700">{specialRateDay.name}</span>
                      <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                        ×{Number(specialRateDay.rate_multiplier).toFixed(2)}
                      </span>
                      <span className="text-xs text-slate-500">
                        {specialRateDay.site_id
                          ? sites.find((site) => site.id === specialRateDay.site_id)?.name ??
                            'אתר לא זמין'
                          : 'כל האתרים'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSpecialRateDay(specialRateDay)}
                      disabled={deletingSpecialRateIds.includes(specialRateDay.id)}
                      aria-label={`מחיקת יום מיוחד ${specialRateDay.name}`}
                      className="rounded-md p-2 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4" aria-label="מדדי שכר">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">סה״כ שעות עבודה</p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Clock className="h-5 w-5 text-blue-600" />
            {totals.hours.toFixed(2)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">שעות נוספות</p>
          <p className="mt-2 text-2xl font-bold text-amber-700">{totals.overtime.toFixed(2)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">שכר ברוטו משוער</p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-bold text-emerald-700">
            <Banknote className="h-5 w-5" />
            {formatCurrency(totals.gross)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-500">משמרות בדוח</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">{totals.shifts}</p>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          הסיכום מציג שעות מתוכננות מול דיווחי זמן בפועל. חישוב השכר משתמש בשעות בפועל כאשר דווחו.
        </p>
        <button
          type="button"
          onClick={handleApproveExceptions}
          disabled={loading || approving || filteredAssignments.length === 0}
          className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-800 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CheckCircle className="h-4 w-4" />
          {approving ? 'מאשר חריגות…' : 'אישור חריגות'}
        </button>
      </div>

      {loadError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="ml-2 inline h-4 w-4" />
          {loadError}
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-semibold text-slate-900">סיכום לפי עובד</h2>
        </div>
        {loading ? (
          <p className="p-8 text-center text-sm text-slate-500">טוען נתוני שכר…</p>
        ) : employeeSummaries.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">לא נמצאו משמרות עבור הסינון שנבחר.</p>
        ) : (
          <div className="divide-y divide-slate-200">
            {employeeSummaries.map((summary) => {
              const isExpanded = expandedEmployeeId === summary.employee.id;
              return (
                <article key={summary.employee.id}>
                  <button
                    type="button"
                    onClick={() => toggleEmployee(summary)}
                    aria-expanded={isExpanded}
                    className="grid w-full grid-cols-1 items-center gap-3 px-5 py-4 text-right hover:bg-slate-50 md:grid-cols-[minmax(12rem,2fr)_1fr_1fr_1.2fr_auto]"
                  >
                    <span className="font-semibold text-slate-900">{summary.employee.full_name}</span>
                    <span className="text-sm text-slate-600">{summary.shifts.length} משמרות</span>
                    <span className="text-sm text-slate-600">
                      מתוכנן {summary.plannedHours.toFixed(2)} · בפועל {summary.actualHours.toFixed(2)} שעות
                    </span>
                    <span className="text-sm font-semibold text-emerald-700">
                      {formatCurrency(summary.grossPay)}
                    </span>
                    <span className="text-slate-400">
                      {isExpanded ? (
                        <ChevronUp className="h-5 w-5" />
                      ) : (
                        <ChevronDown className="h-5 w-5" />
                      )}
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="w-full overflow-x-auto touch-pan-x border-t border-slate-100 bg-slate-50 px-4 py-4">
                      <table className="w-full min-w-[1050px] text-right text-sm">
                        <thead className="text-xs text-slate-500">
                          <tr>
                            <th className="px-3 py-2 font-medium">תאריך ואתר</th>
                            <th className="px-3 py-2 font-medium">שעות בפועל</th>
                            <th className="px-3 py-2 font-medium">100% / 125% / 150%</th>
                            <th className="px-3 py-2 font-medium">שבת 150% / 175% / 200%</th>
                            <th className="px-3 py-2 font-medium">חג / יום מיוחד</th>
                            <th className="px-3 py-2 font-medium">ברוטו</th>
                            <th className="px-3 py-2 font-medium">שמירה</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {summary.shifts.map((assignment) => {
                            const payroll = payrollByAssignment.get(assignment.id);
                            const actual = editActuals[assignment.id];
                            const shiftActualStart = actualStart(assignment);
                            const shiftActualEnd = actualEnd(assignment);
                            const siteName =
                              sites.find((site) => site.id === assignment.site_id)?.name ?? '—';
                            if (!payroll || !actual) return null;
                            const premiumReasons = payroll.rate_reasons.filter(
                              (reason) => reason.startsWith('חג:') || reason.startsWith('יום מיוחד:')
                            );

                            return (
                              <tr key={assignment.id}>
                                <td className="px-3 py-3 align-top">
                                  <div className="font-medium text-slate-800">
                                    {formatDate(assignment.date)}
                                  </div>
                                  <div className="text-xs text-slate-500">{siteName}</div>
                                  <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    shiftActualStart &&
                                    shiftActualEnd &&
                                    assignment.checkin_latitude !== null &&
                                    (assignment.checkout_lat ?? assignment.checkout_latitude) !== null
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : shiftActualStart && shiftActualEnd
                                        ? 'bg-blue-100 text-blue-800'
                                        : 'bg-slate-100 text-slate-600'
                                  }`}>
                                    {shiftActualStart &&
                                    shiftActualEnd &&
                                    assignment.checkin_latitude !== null &&
                                    (assignment.checkout_lat ?? assignment.checkout_latitude) !== null
                                      ? 'אומת ב-GPS'
                                      : shiftActualStart && shiftActualEnd
                                        ? 'שעות בפועל (ידני)'
                                        : 'לפי תכנון'}
                                  </span>
                                  {premiumReasons.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {premiumReasons.map((reason) => (
                                        <span
                                          key={reason}
                                          className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                                        >
                                          {reason}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="space-y-2 px-3 py-3">
                                  <label className="block text-xs text-slate-500">
                                    התחלה
                                    <input
                                      type="datetime-local"
                                      dir="ltr"
                                      value={actual.start}
                                      onChange={(event) =>
                                        updateActualInput(assignment.id, 'start', event.target.value)
                                      }
                                      className="mt-1 block rounded border border-slate-300 bg-white px-2 py-1 text-center text-slate-800 tabular-nums"
                                    />
                                  </label>
                                  <label className="block text-xs text-slate-500">
                                    סיום
                                    <input
                                      type="datetime-local"
                                      dir="ltr"
                                      value={actual.end}
                                      onChange={(event) =>
                                        updateActualInput(assignment.id, 'end', event.target.value)
                                      }
                                      className="mt-1 block rounded border border-slate-300 bg-white px-2 py-1 text-center text-slate-800 tabular-nums"
                                    />
                                  </label>
                                  <span className="block text-xs text-slate-500">
                                    מתוכנן:{' '}
                                    <span dir="ltr" className="inline-block tabular-nums">
                                      {formatTime(assignment.planned_start)}–
                                      {formatTime(assignment.planned_end)}
                                    </span>
                                  </span>
                                  {shiftActualStart && shiftActualEnd && (
                                    <span className="block text-xs text-slate-500">
                                      בפועל:{' '}
                                      <span dir="ltr" className="inline-block tabular-nums">
                                        {formatTime(shiftActualStart)}–
                                        {formatTime(shiftActualEnd)}
                                      </span>
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-3 align-top text-slate-700">
                                  {payroll.regular_hours_100.toFixed(2)} /{' '}
                                  {payroll.overtime_hours_125.toFixed(2)} /{' '}
                                  {payroll.overtime_hours_150.toFixed(2)}
                                  {payroll.is_night_shift && (
                                    <span className="mt-1 block text-xs text-indigo-700">
                                      משמרת לילה · תקן 7 שעות
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-3 align-top text-slate-700">
                                  {payroll.shabbat_hours_150.toFixed(2)} /{' '}
                                  {payroll.shabbat_hours_175.toFixed(2)} /{' '}
                                  {payroll.shabbat_hours_200.toFixed(2)}
                                </td>
                                <td className="px-3 py-3 align-top text-slate-700">
                                  {payroll.special_rate_breakdown.length > 0 ? (
                                    <div className="space-y-1">
                                      {payroll.special_rate_breakdown.map((rate) => (
                                        <div key={`${rate.reason}:${rate.rate_multiplier}`}>
                                          <span className="font-medium">{rate.reason}</span>
                                          <span className="block text-xs text-slate-500">
                                            {rate.hours.toFixed(2)} שעות · ×
                                            {rate.rate_multiplier.toFixed(2)}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="px-3 py-3 align-top font-semibold text-slate-800">
                                  {formatCurrency(payroll.gross_pay)}
                                </td>
                                <td className="px-3 py-3 align-top">
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveActuals(assignment.id)}
                                    disabled={savingIds.includes(assignment.id)}
                                    aria-label={`שמירת שעות בפועל עבור ${summary.employee.full_name}`}
                                    className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                                  >
                                    <Save className="h-3.5 w-3.5" />
                                    שמירה
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const { error } = await supabase
                                        .from('assignments')
                                        .update({
                                          is_approved_by_manager: !assignment.is_approved_by_manager,
                                        })
                                        .eq('id', assignment.id);
                                      if (error) {
                                        showToast(`עדכון אישור החריגה נכשל: ${getErrorMessage(error)}`);
                                        return;
                                      }
                                      setAssignments((current) =>
                                        current.map((item) =>
                                          item.id === assignment.id
                                            ? {
                                                ...item,
                                                is_approved_by_manager:
                                                  !assignment.is_approved_by_manager,
                                              }
                                            : item
                                        )
                                      );
                                    }}
                                    className={`mt-2 inline-flex items-center gap-1 rounded-md px-3 py-2 text-xs font-semibold ${
                                      assignment.is_approved_by_manager
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : hasActualDeviation(assignment)
                                          ? 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                          : 'bg-slate-100 text-slate-500'
                                    }`}
                                    disabled={!assignment.is_approved_by_manager && !hasActualDeviation(assignment)}
                                  >
                                    {assignment.is_approved_by_manager
                                      ? 'אושר ✓'
                                      : hasActualDeviation(assignment)
                                        ? 'אשר חריגה'
                                        : 'אין חריגה'}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 left-5 z-50 max-w-md rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </section>
  );
}
