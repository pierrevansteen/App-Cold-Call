"use client";
import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";

// Flux « implicit » : le lien reçu par email fonctionne même s'il s'ouvre dans un autre
// navigateur (ou dans l'aperçu de l'app Mail) que celui où il a été demandé.
const client = () =>
  createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: "implicit" },
  });

export function LoginForm() {
  const params = useSearchParams();
  const next = params.get("next") ?? "/";
  const linkError = params.get("erreur") === "lien";
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const redirectTo = () => `${window.location.origin}/auth/done?next=${encodeURIComponent(next)}`;

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL)
    return <Link href="/" className="btn btn-primary mt-6 w-full justify-center">Entrer en mode démo</Link>;

  return (
    <div className="mt-6 space-y-4">
      {linkError && (
        <p className="rounded-xl bg-bad-bg p-3 text-sm text-bad">Ce lien a expiré ou a déjà servi. Demandez-en un nouveau ci-dessous.</p>
      )}
      {sent ? (
        <p className="rounded-xl bg-good-bg p-3 text-sm text-good">
          Lien de connexion envoyé. Ouvrez le dernier email reçu et cliquez sur le lien (il n&apos;est valable qu&apos;une fois).
        </p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            const f = new FormData(e.currentTarget);
            const email = String(f.get("email") ?? "").trim();
            const password = String(f.get("password") ?? "");
            const mode = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value;
            setBusy(true);
            if (mode === "link") {
              const { error } = await client().auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo() } });
              setBusy(false);
              if (error) setError(error.message.includes("security purposes") ? "Patientez une minute avant de redemander un lien." : error.message);
              else setSent(true);
              return;
            }
            if (!password) {
              setBusy(false);
              return setError("Saisissez votre mot de passe, ou recevez un lien de connexion par email.");
            }
            const { error } = await client().auth.signInWithPassword({ email, password });
            if (error) {
              setBusy(false);
              return setError(error.message.includes("Invalid login") ? "Email ou mot de passe incorrect." : error.message);
            }
            window.location.replace(next.startsWith("/") ? next : "/");
          }}
          className="space-y-3"
        >
          <input name="email" type="email" required placeholder="vous@entreprise.com" className="input" autoComplete="email" />
          <input name="password" type="password" placeholder="Mot de passe" className="input" autoComplete="current-password" />
          <button value="password" disabled={busy} className="btn btn-primary w-full justify-center disabled:opacity-50">Se connecter</button>
          <button value="link" disabled={busy} className="w-full text-center text-sm text-muted hover:text-cta">Pas de mot de passe ? Recevoir un lien de connexion par email</button>
          {error && <p className="text-sm text-bad">{error}</p>}
        </form>
      )}
    </div>
  );
}
