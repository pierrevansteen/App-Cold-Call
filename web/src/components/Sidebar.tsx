"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTransition } from "react";
import { IconBriefcase, IconCalendar, IconChart, IconChat, IconComments, IconHome, IconMap, IconPhone, IconSettings } from "./icons";
import { signOut, switchWorkspace } from "@/app/actions";
import type { Viewer } from "@/lib/types";

const NAV = [
  { href: "/", label: "Accueil", icon: IconHome },
  { href: "/prospects", label: "Prospects - Recrutement", short: "Recrut.", icon: IconBriefcase },
  { href: "/prospects-maps", label: "Prospects - Maps", short: "Maps", icon: IconMap },
  { href: "/prospects-facebook", label: "Prospects - Facebook", short: "Facebook", icon: IconComments },
  { href: "/agenda", label: "Agenda", icon: IconCalendar },
  { href: "/whatsapp", label: "WhatsApp", icon: IconChat },
  { href: "/appels", label: "Appels", icon: IconPhone },
  { href: "/analytics", label: "Analytics", icon: IconChart },
];

export function Sidebar({ viewer, onboarding }: { viewer: Viewer; onboarding: { done: number; total: number } }) {
  const path = usePathname();
  const [, start] = useTransition();
  // « /prospects » ne doit pas s'allumer sur « /prospects-maps »
  const active = (h: string) => (h === "/" ? path === "/" : path === h || path.startsWith(`${h}/`));
  const initials = viewer.full_name.split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase();

  return (
    <aside className="hidden h-full w-64 shrink-0 flex-col gap-4 border-r border-line bg-white p-4 md:flex">
      <div className="flex items-center justify-between px-1 pt-1">
        <img src="/logo-flugia.svg" alt="FLUGIA" className="h-6" />
        <span className="chip bg-soft text-cta">Appels</span>
      </div>

      {viewer.workspaces.length > 1 ? (
        <select
          className="input text-sm font-semibold"
          defaultValue={viewer.workspace.id}
          onChange={(e) => start(() => switchWorkspace(e.target.value))}
          aria-label="Espace de travail"
        >
          {viewer.workspaces.map((w) => (
            <option key={w.id} value={w.id}>{w.name}</option>
          ))}
        </select>
      ) : (
        <div className="rounded-xl bg-softer px-3 py-2 text-sm font-semibold">{viewer.workspace.name}</div>
      )}

      <Link href="/appels/nouveau" className="btn bg-flugia justify-center text-white shadow-sm hover:opacity-95">
        <span className="h-2 w-2 rounded-full bg-white" /> Enregistrer un appel
      </Link>

      <nav className="flex flex-col gap-1">
        {NAV.map(({ href, label, icon: I }) => (
          <Link
            key={href}
            href={href}
            className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${
              active(href) ? "bg-soft text-cta" : "text-ink-2 hover:bg-softer"
            }`}
          >
            <I className="h-4 w-4" /> {label}
            {href === "/whatsapp" && viewer.wa.unread > 0 && (
              <span className="ml-auto rounded-full bg-[#1faa59] px-1.5 text-[11px] font-bold leading-5 text-white" aria-label={`${viewer.wa.unread} conversation(s) non lue(s)`}>
                {viewer.wa.unread > 99 ? "99+" : viewer.wa.unread}
              </span>
            )}
          </Link>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-3">
        {onboarding.done < onboarding.total && (
          <Link href="/#demarrage" className="rounded-xl border border-line p-3 hover:border-cta">
            <div className="flex justify-between text-xs font-semibold">
              <span>Bien démarrer</span>
              <span className="text-muted">{onboarding.done}/{onboarding.total}</span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-soft">
              <div className="bg-flugia h-1.5 rounded-full" style={{ width: `${(onboarding.done / onboarding.total) * 100}%` }} />
            </div>
          </Link>
        )}
        <Link
          href="/reglages/compte"
          className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium ${active("/reglages") ? "bg-soft text-cta" : "text-ink-2 hover:bg-softer"}`}
        >
          <IconSettings /> Réglages
        </Link>
        <div className="flex items-center gap-3 border-t border-line pt-3">
          <div className="grid h-9 w-9 place-items-center rounded-full bg-soft text-xs font-bold text-cta">{initials}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{viewer.full_name}</div>
            <div className="truncate text-xs text-muted">{viewer.email}</div>
          </div>
          <form action={signOut}>
            <button className="text-xs text-muted hover:text-bad" title="Se déconnecter">Sortir</button>
          </form>
        </div>
      </div>
    </aside>
  );
}

/** Barre de navigation compacte pour mobile. */
export function MobileNav() {
  const path = usePathname();
  const items = [...NAV, { href: "/reglages/compte", label: "Réglages", icon: IconSettings }];
  return (
    <div className="sticky top-0 z-30 border-b border-line bg-white md:hidden">
      <div className="flex items-center justify-between px-4 py-3">
        <img src="/logo-flugia.svg" alt="FLUGIA" className="h-5" />
        <Link href="/appels/nouveau" className="btn bg-flugia py-1.5 text-xs text-white">Enregistrer</Link>
      </div>
      <nav className="flex justify-around border-t border-line">
        {items.map((item) => {
          const { href, icon: I } = item;
          const label = "short" in item && item.short ? item.short : item.label;
          const root = href.split("/").slice(0, 2).join("/");
          const on = href === "/" ? path === "/" : path === root || path.startsWith(`${root}/`);
          return (
            <Link key={href} href={href} className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${on ? "text-cta" : "text-muted"}`}>
              <I className="h-4 w-4" /> {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
