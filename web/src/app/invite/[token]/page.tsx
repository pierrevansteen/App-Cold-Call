import { redirect } from "next/navigation";
import { isDemo, supabaseServer } from "@/lib/supabase/server";

export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (isDemo) redirect("/");
  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) redirect(`/login?next=/invite/${token}`);
  const { data: ws, error } = await sb.rpc("accept_invitation", { invite_token: token });
  if (error)
    return (
      <div className="grid min-h-screen place-items-center p-6">
        <div className="card max-w-sm p-8 text-center">
          <h1 className="text-lg font-bold">Invitation invalide</h1>
          <p className="mt-2 text-sm text-muted">Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau à l&apos;administrateur de l&apos;espace.</p>
        </div>
      </div>
    );
  const { cookies } = await import("next/headers");
  (await cookies()).set("ws", String(ws), { path: "/" });
  redirect("/");
}
