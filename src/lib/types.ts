export type Site = {
  id: string;
  name: string;
  city: string | null;
};

export type ShiftTemplate = {
  id: string;
  site_id: string;
  name: string;
  days_of_week: number[];
  start_time: string;
  end_time: string;
  required_staff: number;
  required_certs: string[];
};

export type Employee = {
  id: string;
  full_name: string;
  phone: string | null;
  certs: string[];
  cert_expiry_date: string | null;
  blocked_site_ids: string[];
  max_weekly_hours: number;
};

export type ConstraintStatus = "UNAVAILABLE" | "PREFERRED";

export type Constraint = {
  id: string;
  employee_id: string;
  shift_date: string;
  shift_template_id: string | null;
  status: ConstraintStatus;
  note: string | null;
};

export type AssignmentStatus = "OPEN_HOLE" | "ASSIGNED" | "PUBLISHED";

export type Assignment = {
  id: string;
  site_id: string;
  shift_template_id: string;
  employee_id: string | null;
  shift_date: string;
  planned_start: string;
  planned_end: string;
  status: AssignmentStatus;
};

export type PlannedTimes = {
  planned_start: string;
  planned_end: string;
};

export type Bundle = {
  sites: Site[];
  templates: ShiftTemplate[];
  employees: Employee[];
  constraints: Constraint[];
  assignments: Assignment[];
};
