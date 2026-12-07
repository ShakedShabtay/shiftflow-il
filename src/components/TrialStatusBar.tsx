'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { supabase } from '@/lib/supabase';

const TRIAL_LENGTH_DAYS = 14;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

const PLANS = [
  { id: 'starter', name: 'Starter', price: 199, description: 'עד 15 עובדים' },
  { id: 'growth', name: 'Growth', price: 399, description: 'עד 50 עובדים, ריבוי אתרים והחלפות אוטונומיות' },
  { id: 'scale', name: 'Scale', price: 790, description: 'ללא הגבלת אתרים, Auto-Scheduler ו־API' },
] as const;

type PlanId = (typeof PLANS)[number]['id'];

interface Organization {
  id: string;
  name: string;
  created_at: string;
}

export default function TrialStatusBar() {
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [daysRemaining, setDaysRemaining] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<PlanId>('growth');
  const [upgradeError, setUpgradeError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let clock: number | undefined;

    const loadOrganization = async () => {
      try {
        const { data, error } = await supabase
          .from('organizations')
          .select('id, name, created_at')
          .maybeSingle();
        if (!active) return;
        if (error) {
          console.error('Failed to load organization trial status:', error);
          setLoadError('לא ניתן לטעון את סטטוס תקופת הניסיון.');
          return;
        }
        if (!data) return;

        const loadedOrganization = data as Organization;
        const createdAt = Date.parse(loadedOrganization.created_at);
        if (!Number.isFinite(createdAt)) {
          console.error('Organization has an invalid created_at value:', loadedOrganization.created_at);
          setLoadError('תאריך יצירת הארגון אינו תקין.');
          return;
        }
        setOrganization(loadedOrganization);

        const updateRemainingDays = () => {
          setDaysRemaining(
            Math.max(
              0,
              Math.ceil((createdAt + TRIAL_LENGTH_DAYS * DAY_IN_MS - Date.now()) / DAY_IN_MS)
            )
          );
        };
        updateRemainingDays();
        clock = window.setInterval(updateRemainingDays, 60 * 60 * 1000);
      } catch (cause) {
        console.error('Failed to load organization trial status:', cause);
        if (active) setLoadError('לא ניתן לטעון את סטטוס תקופת הניסיון.');
      }
    };

    void loadOrganization();

    return () => {
      active = false;
      if (clock !== undefined) window.clearInterval(clock);
    };
  }, []);

  const activatePlan = () => {
    if (!organization) return;
    setUpgradeError(null);
    const plan = PLANS.find((item) => item.id === selectedPlan);
    if (!plan) return;

    const checkoutUrl = process.env.NEXT_PUBLIC_CHECKOUT_URL?.trim();
    if (checkoutUrl) {
      try {
        const checkout = new URL(checkoutUrl);
        checkout.searchParams.set('plan', plan.id);
        checkout.searchParams.set('organization_id', organization.id);
        window.location.assign(checkout.toString());
      } catch {
        setUpgradeError('קישור הסליקה שהוגדר אינו תקין.');
      }
      return;
    }

    const configuredSalesNumber = process.env.NEXT_PUBLIC_SALES_WHATSAPP?.trim();
    const salesNumber = configuredSalesNumber?.replace(/\D/g, '');
    if (!salesNumber) {
      setUpgradeError('לא הוגדר קישור סליקה או מספר WhatsApp של מחלקת המכירות.');
      return;
    }
    const internationalNumber = salesNumber.startsWith('0')
      ? `972${salesNumber.slice(1)}`
      : salesNumber;
    const message = `שלום, אני מעוניין לשדרג את הארגון ${organization.name} למסלול ${plan.name} בעלות ₪${plan.price} לחודש.`;
    window.location.assign(
      `https://wa.me/${internationalNumber}?text=${encodeURIComponent(message)}`
    );
  };

  if (loadError) {
    return (
      <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
        {loadError}
      </p>
    );
  }
  if (!organization || daysRemaining === null) return null;

  return (
    <>
      <aside
        dir="rtl"
        className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-950"
      >
        <p>
          תקופת ניסיון חינם (מסלול Growth) — נותרו <strong>{daysRemaining} ימים</strong>
        </p>
        <button
          type="button"
          onClick={() => {
            setUpgradeError(null);
            setUpgradeOpen(true);
          }}
          className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800"
        >
          לשדרוג והסדרת מנוי · שדרוג מסלול
        </button>
      </aside>

      {upgradeOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setUpgradeOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="upgrade-title"
            dir="rtl"
            className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl sm:p-7"
          >
            <header className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="upgrade-title" className="text-xl font-black text-slate-950">
                  בוחרים מסלול ל־{organization.name}
                </h2>
                <p className="mt-1 text-sm text-slate-600">כל המחירים לחודש, לפני מע״מ ככל שחל.</p>
              </div>
              <button
                type="button"
                aria-label="סגירת חלון שדרוג"
                onClick={() => setUpgradeOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <fieldset className="space-y-3">
              <legend className="sr-only">בחירת מסלול</legend>
              {PLANS.map((plan) => (
                <label
                  key={plan.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${
                    selectedPlan === plan.id
                      ? 'border-blue-600 bg-blue-50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="upgrade-plan"
                    value={plan.id}
                    checked={selectedPlan === plan.id}
                    onChange={() => setSelectedPlan(plan.id)}
                    className="mt-1 accent-blue-700"
                  />
                  <span className="flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-2">
                      <strong>{plan.name}</strong>
                      <span className="font-bold">₪{plan.price} לחודש</span>
                    </span>
                    <span className="mt-1 block text-sm text-slate-600">{plan.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            {upgradeError && (
              <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
                {upgradeError}
              </p>
            )}
            <button
              type="button"
              onClick={activatePlan}
              className="mt-5 w-full rounded-xl bg-emerald-700 px-4 py-3 font-bold text-white hover:bg-emerald-800"
            >
              הפעל מנוי עכשיו
            </button>
          </section>
        </div>
      )}
    </>
  );
}
