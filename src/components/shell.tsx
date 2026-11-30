"use client";

import { CalendarOff, CalendarRange, MapPin, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cx } from "./ui";

const links = [
  { href: "/", label: "לוח שיבוץ", icon: CalendarRange },
  { href: "/employees", label: "עובדים", icon: Users },
  { href: "/sites", label: "אתרים", icon: MapPin },
  { href: "/constraints", label: "אילוצים", icon: CalendarOff },
];

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-[#f3f5f7]">
      <aside className="fixed inset-y-0 start-0 z-30 flex w-64 flex-col border-e border-slate-800 bg-slate-950 text-white">
        <div className="border-b border-white/10 px-5 py-6">
          <p className="text-xs tracking-wide text-teal-300">עובדי שטח</p>
          <h1 className="mt-1 text-xl font-semibold">סידור עבודה</h1>
        </div>
        <nav className="flex flex-1 flex-col gap-1 p-3">
          {links.map((link) => {
            const active = pathname === link.href;
            const Icon = link.icon;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cx(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition",
                  active ? "bg-white text-slate-950" : "text-slate-300 hover:bg-white/10 hover:text-white",
                )}
              >
                <Icon className="size-4" />
                {link.label}
              </Link>
            );
          })}
        </nav>
        <p className="px-5 py-4 text-xs leading-5 text-slate-500">מנוחה מינימלית: 8 שעות בין משמרות</p>
      </aside>
      <main className="ps-64">
        <div className="mx-auto max-w-7xl px-6 py-6">{children}</div>
      </main>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 className="text-2xl font-semibold text-slate-950">{title}</h2>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      {actions}
    </div>
  );
}
