import { Notifications } from "./Notifications";
import { listNotifications } from "@/lib/data";

export async function PageHeader({ title, subtitle, children }: { title: React.ReactNode; subtitle?: React.ReactNode; children?: React.ReactNode }) {
  const notifs = await listNotifications();
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        {subtitle && <div className="mb-1 text-sm text-muted">{subtitle}</div>}
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      </div>
      <div className="flex items-center gap-2">
        {children}
        <Notifications items={notifs} />
      </div>
    </header>
  );
}
