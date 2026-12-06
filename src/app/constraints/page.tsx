'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Constraint, Employee } from '@/lib/scheduler';
import { Plus, Trash2 } from 'lucide-react';

export default function ConstraintsPage() {
  const [constraints, setConstraints] = useState<Constraint[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [empId, setEmpId] = useState('');
  const [date, setDate] = useState('');
  const [shiftType, setShiftType] = useState<'MORNING' | 'EVENING' | 'NIGHT' | 'ALL_DAY'>('ALL_DAY');
  const [status, setStatus] = useState<'UNAVAILABLE' | 'PREFERRED'>('UNAVAILABLE');
  const [notes, setNotes] = useState('');

  const load = async () => {
    const [cRes, eRes] = await Promise.all([
      supabase.from('constraints').select('*').order('date', { ascending: false }),
      supabase.from('employees').select('*').order('full_name'),
    ]);
    if (cRes.data) setConstraints(cRes.data);
    if (eRes.data) {
      setEmployees(eRes.data);
      if (eRes.data.length > 0 && !empId) setEmpId(eRes.data[0].id);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empId || !date) return;
    await supabase.from('constraints').insert({
      employee_id: empId,
      date,
      shift_type: shiftType,
      status,
      source: 'MANUAL',
      notes,
    });
    setNotes('');
    load();
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <h2 className="text-2xl font-bold">ניהול אילוצים וזמינות</h2>

      <form onSubmit={handleAdd} className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <select
            value={empId}
            onChange={(e) => setEmpId(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
          >
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.full_name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
            required
          />
          <select
            value={shiftType}
            onChange={(e) => setShiftType(e.target.value as any)}
            className="border rounded-lg px-3 py-2 text-sm"
          >
            <option value="ALL_DAY">כל היום</option>
            <option value="MORNING">בוקר</option>
            <option value="EVENING">ערב</option>
            <option value="NIGHT">לילה</option>
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as any)}
            className="border rounded-lg px-3 py-2 text-sm"
          >
            <option value="UNAVAILABLE">לא זמין</option>
            <option value="PREFERRED">מעדיף משמרת</option>
          </select>
          <input
            placeholder="הערה (מילואים, לימודים...)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="border rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <button className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold">
          <Plus className="w-4 h-4" />
          הוסף אילוץ
        </button>
      </form>

      <div className="w-full overflow-x-auto touch-pan-x rounded-xl border border-slate-200 bg-white">
        <div className="w-full overflow-x-auto touch-pan-x">
        <table className="w-full text-right text-sm">
          <thead className="bg-slate-100 border-b">
            <tr>
              <th className="p-3">עובד</th>
              <th className="p-3">תאריך</th>
              <th className="p-3">משמרת</th>
              <th className="p-3">סטטוס</th>
              <th className="p-3">מקור</th>
              <th className="p-3">הערות</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {constraints.map((c) => {
              const emp = employees.find((e) => e.id === c.employee_id);
              return (
                <tr key={c.id} className="border-b hover:bg-slate-50">
                  <td className="p-3 font-medium">{emp?.full_name || '—'}</td>
                  <td className="p-3">{c.date}</td>
                  <td className="p-3">{c.shift_type}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-medium ${
                        c.status === 'UNAVAILABLE' ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {c.status === 'UNAVAILABLE' ? 'לא זמין' : 'העדפה'}
                    </span>
                  </td>
                  <td className="p-3 text-xs text-slate-500">{c.source}</td>
                  <td className="p-3 text-slate-600">{c.notes || '—'}</td>
                  <td className="p-3">
                    <button
                      onClick={async () => {
                        await supabase.from('constraints').delete().eq('id', c.id);
                        load();
                      }}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
