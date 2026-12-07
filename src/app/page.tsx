import Link from 'next/link';
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  CalendarCheck2,
  Clock3,
  MapPinCheck,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  WalletCards,
} from 'lucide-react';

const workflow = [
  {
    step: '01',
    Icon: MessageCircle,
    title: 'אוספים אילוצים בוואטסאפ',
    description: 'הצוות שולח זמינות ואילוצים בשיחה הרגילה שלו — בלי להוריד אפליקציה ובלי לרדוף אחרי תשובות.',
  },
  {
    step: '02',
    Icon: CalendarCheck2,
    title: 'משבצים ומחליפים אוטומטית',
    description: 'מייצרים סידור חכם לפי זמינות וכשירויות, ומוצאים מחליף כשמשמרת מתפנה ברגע האחרון.',
  },
  {
    step: '03',
    Icon: MapPinCheck,
    title: 'חותמים נוכחות עם GPS',
    description: 'הכניסה והיציאה מתועדות במיקום. קוד השער ותדריך האתר נחשפים לעובד רק אחרי החתמת כניסה.',
  },
  {
    step: '04',
    Icon: WalletCards,
    title: 'סוגרים שעות ושכר',
    description: 'רואים שעות נוספות לפי 100% / 125% / 150%, מאשרים חריגות ומייצאים דוח מוכן לרואה החשבון.',
  },
];

const plans = [
  {
    name: 'Starter',
    price: '199',
    description: 'לעסק שמתחיל לנהל משמרות בצורה מסודרת.',
    features: ['עד 15 עובדים', 'לוח שיבוצים שבועי', 'איסוף אילוצים בוואטסאפ', 'דוח שעות בסיסי'],
    href: '/signup?plan=starter',
  },
  {
    name: 'Growth',
    price: '399',
    description: 'לצוותים שגדלים ומנהלים כמה אתרים.',
    features: ['עד 50 עובדים', 'ריבוי אתרים', 'החלפות משמרות אוטונומיות', 'GPS ודוחות שכר'],
    href: '/signup?plan=growth',
    recommended: true,
  },
  {
    name: 'Scale',
    price: '790',
    description: 'לתפעול רחב, אוטומציה וחיבור למערכות.',
    features: ['ללא הגבלת אתרים', 'Auto-Scheduler', 'API וחיבורי אינטגרציה', 'כל יכולות Growth'],
    href: '/signup?plan=scale',
  },
];

export default function LandingPage() {
  return (
    <main className="min-h-screen bg-white text-slate-950" dir="rtl">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" aria-label="ShiftFlow - עמוד הבית" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-700 text-white">
            <Building2 className="h-5 w-5" />
          </span>
          <span>
            <strong className="block text-lg leading-tight">ShiftFlow</strong>
            <span className="text-xs text-slate-500">תפעול שטח, בלי כאב ראש</span>
          </span>
        </Link>
        <Link href="/login" className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800">
          כניסה למערכת
        </Link>
      </header>

      <section className="relative isolate overflow-hidden bg-slate-950 text-white">
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_75%_5%,rgba(37,99,235,0.42),transparent_44%),radial-gradient(ellipse_at_10%_90%,rgba(14,165,233,0.2),transparent_42%)]" />
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="max-w-3xl">
            <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-blue-300/30 bg-blue-400/10 px-3 py-1.5 text-sm font-semibold text-blue-200">
              <Sparkles className="h-4 w-4" />
              משמרות, נוכחות ושכר — במקום אחד
            </p>
            <h1 className="text-4xl font-black leading-[1.15] tracking-tight sm:text-5xl lg:text-6xl">
              מערכת הפעלה לתפעול שטח שגרה בוואטסאפ — מאילוצים ועד שכר
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-300 sm:text-xl">
              חוסכים עד 6 שעות עבודה בשבוע, מצמצמים דליפת שכר ומנהלים כל משמרת — מהבקשה הראשונה ועד הייצוא לרואה החשבון.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link href="/signup" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-blue-500 px-6 py-3.5 text-base font-bold text-white shadow-lg shadow-blue-950/30 transition hover:bg-blue-400">
                התחל ניסיון חינם — הקמה ב-3 דקות
                <ArrowLeft className="h-5 w-5" />
              </Link>
              <Link href="/login" className="inline-flex min-h-14 items-center justify-center rounded-xl border border-white/20 bg-white/5 px-6 py-3.5 text-base font-semibold text-white transition hover:bg-white/10">
                כניסה למערכת
              </Link>
            </div>
            <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-400">
              <span className="inline-flex items-center gap-2"><BadgeCheck className="h-4 w-4 text-emerald-400" />בלי פרטי אשראי להתחלה</span>
              <span className="inline-flex items-center gap-2"><Clock3 className="h-4 w-4 text-blue-300" />הקמה עצמאית בכ-3 דקות</span>
            </div>
          </div>

          <div className="mx-auto w-full max-w-xl">
            <div className="rounded-3xl border border-white/10 bg-white/[0.07] p-4 shadow-2xl shadow-black/30 backdrop-blur sm:p-6">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div>
                  <p className="text-xs font-medium text-slate-400">סידור שבועי · תצוגת מנהל</p>
                  <h2 className="mt-1 text-lg font-bold">השבוע בשליטה</h2>
                </div>
                <span className="rounded-full bg-emerald-400/15 px-3 py-1.5 text-xs font-bold text-emerald-300">פורסם לצוות</span>
              </div>
              <div className="space-y-3 py-4">
                {[
                  ['א׳ · 08:00–16:00', 'מרכז לוגיסטי', '2 עובדים'],
                  ['ב׳ · 16:00–00:00', 'סניף מרכז העיר', '3 עובדים'],
                  ['ג׳ · 07:00–15:00', 'מרפאת צפון', '2 עובדים'],
                ].map(([time, site, people]) => (
                  <div key={time} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-3.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-400/15 text-blue-300">
                      <CalendarCheck2 className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{site}</p>
                      <p className="mt-0.5 text-xs text-slate-400">{time}</p>
                    </div>
                    <span className="text-xs text-slate-400">{people}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-4">
                <div className="rounded-xl bg-emerald-400/10 p-3">
                  <p className="text-xs text-slate-400">נוכחות GPS</p>
                  <p className="mt-1 text-sm font-bold text-emerald-300">כל ההחתמות תועדו</p>
                </div>
                <div className="rounded-xl bg-blue-400/10 p-3">
                  <p className="text-xs text-slate-400">דוח שכר</p>
                  <p className="mt-1 text-sm font-bold text-blue-200">מוכן לייצוא</p>
                </div>
              </div>
            </div>
            <p className="mt-3 text-center text-xs text-slate-400">פחות הודעות למנהל. יותר שליטה בשטח.</p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-bold text-blue-700">פשוט מקצה לקצה</p>
          <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">מהוואטסאפ ועד תלוש השכר</h2>
          <p className="mt-4 leading-7 text-slate-600">כל שלב בתפעול המשמרות מתועד, מחובר לשלב הבא ונגיש למנהל בזמן אמת.</p>
        </div>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {workflow.map(({ step, Icon, title, description }) => (
            <article key={step} className="relative rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-lg">
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Icon className="h-6 w-6" /></span>
                <span className="text-sm font-black text-slate-300">{step}</span>
              </div>
              <h3 className="mt-5 text-lg font-bold">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-slate-200 bg-slate-50 py-16">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="text-center">
            <h2 className="text-2xl font-black sm:text-3xl">נבנה למקומות שבהם כל משמרת חשובה</h2>
            <p className="mt-3 text-slate-600">תהליך אחד ברור לצוותים שעובדים מסביב לשעון.</p>
          </div>
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {['חברות אבטחה', 'רשתות קמעונאות', 'מסעדות', 'לוגיסטיקה', 'מרפאות'].map((industry) => (
              <div key={industry} className="flex min-h-20 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-center font-semibold text-slate-700">
                <ShieldCheck className="h-5 w-5 shrink-0 text-blue-700" />
                {industry}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-bold text-blue-700">תמחור שקוף</p>
          <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">מסלול שמתאים לגודל הצוות</h2>
          <p className="mt-4 text-slate-600">מתחילים קטן, מתרחבים כשצריך — בלי עלויות נסתרות.</p>
        </div>
        <div className="mt-12 grid items-stretch gap-5 lg:grid-cols-3">
          {plans.map((plan) => (
            <article key={plan.name} className={`relative flex flex-col rounded-2xl border bg-white p-6 shadow-sm sm:p-8 ${plan.recommended ? 'border-blue-600 ring-2 ring-blue-600/10' : 'border-slate-200'}`}>
              {plan.recommended && <span className="absolute -top-3 right-6 rounded-full bg-blue-700 px-3 py-1 text-xs font-bold text-white">המסלול המומלץ</span>}
              <h3 className="text-xl font-black">{plan.name}</h3>
              <p className="mt-2 min-h-12 text-sm leading-6 text-slate-600">{plan.description}</p>
              <p className="mt-5 flex items-baseline gap-1">
                <span className="text-4xl font-black">₪{plan.price}</span>
                <span className="text-sm text-slate-500">/ חודש</span>
              </p>
              <ul className="mt-6 flex-1 space-y-3 border-t border-slate-100 pt-5">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2 text-sm text-slate-700">
                    <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    {feature}
                  </li>
                ))}
              </ul>
              <Link href={plan.href} className={`mt-8 inline-flex min-h-12 items-center justify-center rounded-xl px-4 py-3 text-sm font-bold transition ${plan.recommended ? 'bg-blue-700 text-white hover:bg-blue-800' : 'border border-slate-300 text-slate-800 hover:bg-slate-50'}`}>
                התחילו ניסיון חינם
              </Link>
            </article>
          ))}
        </div>
      </section>

      <section className="bg-blue-700 px-5 py-14 text-white sm:px-8">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-6 text-center sm:flex-row sm:text-right">
          <div>
            <h2 className="text-2xl font-black sm:text-3xl">מוכנים להחזיר את השליטה למשמרת?</h2>
            <p className="mt-2 text-blue-100">מקימים את האתר והצוות הראשונים בכמה דקות.</p>
          </div>
          <Link href="/signup" className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 font-bold text-blue-800 transition hover:bg-blue-50">
            התחל ניסיון חינם <ArrowLeft className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <footer className="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-7 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <span>© ShiftFlow · ניהול משמרות ותפעול שטח</span>
        <div className="flex gap-4">
          <Link href="/login" className="hover:text-blue-700">כניסה למערכת</Link>
          <Link href="/signup" className="hover:text-blue-700">פתיחת חשבון</Link>
          <Link href="/terms" className="hover:text-blue-700">תנאי שימוש</Link>
          <Link href="/privacy" className="hover:text-blue-700">מדיניות פרטיות</Link>
        </div>
      </footer>
    </main>
  );
}
