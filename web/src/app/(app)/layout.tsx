import { redirect } from "next/navigation";
import { MobileNav, Sidebar } from "@/components/Sidebar";
import { getViewer } from "@/lib/data";
import { onboardingSteps } from "@/lib/onboarding";
import { isDemo } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const ob = await onboardingSteps(viewer);
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar viewer={viewer} onboarding={{ done: ob.done, total: ob.total }} />
      <main className="flex-1 overflow-y-auto">
        <MobileNav />
        {isDemo && (
          <div className="bg-flugia hidden px-6 py-1.5 text-center text-xs font-medium text-white sm:block">
            Mode démo : données d&apos;exemple en mémoire. Renseignez les variables Supabase pour passer en production.
          </div>
        )}
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-10">{children}</div>
      </main>
    </div>
  );
}
