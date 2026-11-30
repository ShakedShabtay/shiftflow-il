import type { Constraint, Employee, ShiftTemplate, Site } from "./types";

function id(n: number) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

export function buildDemo(weekDates: string[]) {
  const sites: Site[] = [
    { id: id(1), name: "מחסן לוגיסטי אשדוד", city: "אשדוד" },
    { id: id(2), name: "אתר בנייה חיפה", city: "חיפה" },
    { id: id(3), name: "נמל אילת", city: "אילת" },
  ];

  const templates: ShiftTemplate[] = [
    {
      id: id(11),
      site_id: sites[0].id,
      name: "בוקר",
      days_of_week: [0, 1, 2, 3, 4],
      start_time: "07:00",
      end_time: "15:00",
      required_staff: 2,
      required_certs: ["בטיחות"],
    },
    {
      id: id(12),
      site_id: sites[1].id,
      name: "צהריים",
      days_of_week: [0, 1, 2, 3, 4],
      start_time: "15:00",
      end_time: "23:00",
      required_staff: 1,
      required_certs: ["עבודה בגובה"],
    },
    {
      id: id(13),
      site_id: sites[2].id,
      name: "לילה",
      days_of_week: [0, 1, 2, 3, 4, 5],
      start_time: "22:00",
      end_time: "08:00",
      required_staff: 2,
      required_certs: ["עבודה בלילה"],
    },
  ];

  const people: Array<Omit<Employee, "id"> & { n: number }> = [
    { n: 101, full_name: "יוסי כהן", phone: "050-1000001", certs: ["בטיחות"], cert_expiry_date: "2027-06-30", blocked_site_ids: [sites[1].id], max_weekly_hours: 40 },
    { n: 102, full_name: "דנה לוי", phone: "050-1000002", certs: ["בטיחות", "עבודה בגובה"], cert_expiry_date: "2027-06-30", blocked_site_ids: [], max_weekly_hours: 40 },
    { n: 103, full_name: "אבי מזרחי", phone: "050-1000003", certs: ["בטיחות"], cert_expiry_date: "2027-08-01", blocked_site_ids: [], max_weekly_hours: 40 },
    { n: 104, full_name: "מיכל אברהם", phone: "050-1000004", certs: ["עבודה בגובה"], cert_expiry_date: "2027-04-15", blocked_site_ids: [], max_weekly_hours: 32 },
    { n: 105, full_name: "עומר חדד", phone: "050-1000005", certs: ["בטיחות", "עבודה בלילה"], cert_expiry_date: "2027-06-30", blocked_site_ids: [], max_weekly_hours: 40 },
    { n: 106, full_name: "נועה ביטון", phone: "050-1000006", certs: ["עבודה בלילה"], cert_expiry_date: "2027-09-01", blocked_site_ids: [sites[2].id], max_weekly_hours: 40 },
    { n: 107, full_name: "איתי פרץ", phone: "050-1000007", certs: ["בטיחות", "עבודה בלילה"], cert_expiry_date: "2027-06-30", blocked_site_ids: [sites[0].id], max_weekly_hours: 40 },
    { n: 108, full_name: "שירה גולן", phone: "050-1000008", certs: ["עבודה בלילה"], cert_expiry_date: "2027-05-20", blocked_site_ids: [], max_weekly_hours: 30 },
    { n: 109, full_name: "רועי אוחיון", phone: "050-1000009", certs: ["בטיחות", "עבודה בגובה"], cert_expiry_date: "2027-06-30", blocked_site_ids: [sites[0].id], max_weekly_hours: 40 },
    { n: 110, full_name: "מאיה דהן", phone: "050-1000010", certs: ["עבודה בגובה", "עבודה בלילה"], cert_expiry_date: "2027-07-12", blocked_site_ids: [], max_weekly_hours: 40 },
    { n: 111, full_name: "אלירן שמעוני", phone: "050-1000011", certs: ["בטיחות", "מלגזה"], cert_expiry_date: "2027-03-01", blocked_site_ids: [], max_weekly_hours: 40 },
    { n: 112, full_name: "הילה נחום", phone: "050-1000012", certs: ["בטיחות", "עבודה בגובה"], cert_expiry_date: "2027-06-30", blocked_site_ids: [], max_weekly_hours: 24 },
    { n: 113, full_name: "תומר אזולאי", phone: "050-1000013", certs: ["עבודה בלילה", "בטיחות"], cert_expiry_date: "2027-11-11", blocked_site_ids: [], max_weekly_hours: 40 },
    { n: 114, full_name: "יעל משה", phone: "050-1000014", certs: ["בטיחות", "עזרה ראשונה"], cert_expiry_date: "2026-12-10", blocked_site_ids: [], max_weekly_hours: 40 },
    { n: 115, full_name: "ברק אלון", phone: "050-1000015", certs: ["בטיחות", "עבודה בגובה"], cert_expiry_date: "2026-11-01", blocked_site_ids: [sites[1].id], max_weekly_hours: 40 },
  ];

  const employees: Employee[] = people.map(({ n, ...employee }) => ({ id: id(n), ...employee }));

  const constraints: Constraint[] = [
    { id: id(201), employee_id: employees[0].id, shift_date: weekDates[0], shift_template_id: templates[0].id, status: "UNAVAILABLE", note: "אירוע משפחתי" },
    { id: id(202), employee_id: employees[1].id, shift_date: weekDates[1], shift_template_id: null, status: "UNAVAILABLE", note: "יום שלם" },
    { id: id(203), employee_id: employees[2].id, shift_date: weekDates[2], shift_template_id: templates[1].id, status: "UNAVAILABLE", note: "הכשרה" },
    { id: id(204), employee_id: employees[3].id, shift_date: weekDates[3], shift_template_id: templates[0].id, status: "UNAVAILABLE", note: "רופא" },
    { id: id(205), employee_id: employees[4].id, shift_date: weekDates[4], shift_template_id: templates[2].id, status: "UNAVAILABLE", note: "לא זמין ללילה" },
    { id: id(206), employee_id: employees[7].id, shift_date: weekDates[5], shift_template_id: templates[2].id, status: "UNAVAILABLE", note: "שישי בלילה" },
    { id: id(207), employee_id: employees[6].id, shift_date: weekDates[0], shift_template_id: templates[2].id, status: "UNAVAILABLE", note: "חסימת לילה" },
    { id: id(208), employee_id: employees[10].id, shift_date: weekDates[2], shift_template_id: templates[0].id, status: "UNAVAILABLE", note: "מלאי" },
  ];

  return { sites, templates, employees, constraints };
}
