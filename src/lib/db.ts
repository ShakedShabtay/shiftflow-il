import { humanError } from "./format";
import { supabase } from "./supabase";
import type {
  Assignment,
  AssignmentStatus,
  Bundle,
  Constraint,
  ConstraintStatus,
  Employee,
  ShiftTemplate,
  Site,
} from "./types";

function fail(error: { message: string } | null) {
  if (error) throw new Error(humanError(error.message));
}

function asStrings(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function asNumbers(value: unknown) {
  return Array.isArray(value) ? value.map(Number).filter((item) => !Number.isNaN(item)) : [];
}

function trimTime(value: string) {
  return value.slice(0, 5);
}

async function selectAll<T>(table: string) {
  const { data, error } = await supabase.from(table).select("*");
  fail(error);
  return (data ?? []) as T[];
}

export async function fetchBundle(): Promise<Bundle> {
  const [sites, templates, employees, constraints, assignments] = await Promise.all([
    selectAll<Site>("sites"),
    selectAll<Record<string, unknown>>("shift_templates"),
    selectAll<Record<string, unknown>>("employees"),
    selectAll<Record<string, unknown>>("constraints"),
    selectAll<Record<string, unknown>>("assignments"),
  ]);

  return {
    sites: sites
      .map((site) => ({
        id: site.id,
        name: site.name,
        city: site.city ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "he")),
    templates: templates
      .map((row) => ({
        id: String(row.id),
        site_id: String(row.site_id),
        name: String(row.name),
        days_of_week: asNumbers(row.days_of_week),
        start_time: trimTime(String(row.start_time)),
        end_time: trimTime(String(row.end_time)),
        required_staff: Number(row.required_staff),
        required_certs: asStrings(row.required_certs),
      }))
      .sort((a, b) => a.start_time.localeCompare(b.start_time) || a.name.localeCompare(b.name, "he")),
    employees: employees
      .map((row) => ({
        id: String(row.id),
        full_name: String(row.full_name),
        phone: row.phone ? String(row.phone) : null,
        certs: asStrings(row.certs),
        cert_expiry_date: row.cert_expiry_date ? String(row.cert_expiry_date) : null,
        blocked_site_ids: asStrings(row.blocked_site_ids),
        max_weekly_hours: Number(row.max_weekly_hours),
      }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name, "he")),
    constraints: constraints.map((row) => ({
      id: String(row.id),
      employee_id: String(row.employee_id),
      shift_date: String(row.shift_date),
      shift_template_id: row.shift_template_id ? String(row.shift_template_id) : null,
      status: (row.status as ConstraintStatus) ?? "UNAVAILABLE",
      note: row.note ? String(row.note) : null,
    })),
    assignments: assignments.map((row) => ({
      id: String(row.id),
      site_id: String(row.site_id),
      shift_template_id: String(row.shift_template_id),
      employee_id: row.employee_id ? String(row.employee_id) : null,
      shift_date: String(row.shift_date),
      planned_start: String(row.planned_start),
      planned_end: String(row.planned_end),
      status: row.status as AssignmentStatus,
    })),
  };
}

export async function saveSite(site: Site) {
  const { error } = await supabase.from("sites").upsert(site);
  fail(error);
}

export async function saveTemplate(template: ShiftTemplate) {
  const { error } = await supabase.from("shift_templates").upsert({
    ...template,
    start_time: template.start_time.length === 5 ? `${template.start_time}:00` : template.start_time,
    end_time: template.end_time.length === 5 ? `${template.end_time}:00` : template.end_time,
  });
  fail(error);
}

export async function saveEmployee(employee: Employee) {
  const { error } = await supabase.from("employees").upsert(employee);
  fail(error);
}

export async function saveConstraint(constraint: Constraint) {
  const { error } = await supabase.from("constraints").upsert(constraint);
  fail(error);
}

export async function deleteById(table: string, id: string) {
  const { error } = await supabase.from(table).delete().eq("id", id);
  fail(error);
}

export async function deleteWhere(table: string, column: string, value: string) {
  const { error } = await supabase.from(table).delete().eq(column, value);
  fail(error);
}

export async function deleteWhereIn(table: string, column: string, values: string[]) {
  if (!values.length) return;
  const { error } = await supabase.from(table).delete().in(column, values);
  fail(error);
}

export async function insertAssignments(rows: Omit<Assignment, "id">[]) {
  if (!rows.length) return;
  const { error } = await supabase.from("assignments").insert(
    rows.map((row) => ({ ...row, id: crypto.randomUUID() })),
  );
  fail(error);
}

export async function assignSlot(id: string, employeeId: string | null, status: AssignmentStatus) {
  const { error } = await supabase
    .from("assignments")
    .update({ employee_id: employeeId, status })
    .eq("id", id);
  fail(error);
}

export async function publishWeek(weekStart: string, weekEnd: string) {
  const { error } = await supabase
    .from("assignments")
    .update({ status: "PUBLISHED" })
    .eq("status", "ASSIGNED")
    .gte("shift_date", weekStart)
    .lte("shift_date", weekEnd);
  fail(error);
}

export async function clearWorkspace() {
  for (const table of ["assignments", "constraints", "shift_templates", "employees", "sites"]) {
    const { error } = await supabase.from(table).delete().not("id", "is", null);
    fail(error);
  }
}

export async function insertMany(table: string, rows: object[]) {
  if (!rows.length) return;
  const { error } = await supabase.from(table).insert(rows);
  fail(error);
}
