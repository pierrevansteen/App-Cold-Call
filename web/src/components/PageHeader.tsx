import { Notifications } from "./Notifications";
import { listNotifications } from "@/lib/data";

export async function PageHeader({ title, subtitle, children }: { title: React.ReactNode; subtitle?: React.ReactNode; children?: React.ReactNode }) {
  const notifs = await listNotifications();
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 md:flex-nowrap">
      <div className="min-w-0">
        {subtitle && <div className="mb-1 text-sm text-muted">{subtitle}</div>}
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2 md:shrink-0 md:flex-nowrap">
        {children}
        <Notifications items={notifs} />
      </div>
    </header>
  );
}
