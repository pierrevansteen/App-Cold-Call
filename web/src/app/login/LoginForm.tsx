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
          action={async (f) => {
            setError(null);
            const { error } = await client().auth.signInWithOtp({ email: String(f.get("email")), options: { emailRedirectTo: redirectTo() } });
            if (error) setError(error.message.includes("security purposes") ? "Patientez une minute avant de redemander un lien." : error.message);
            else setSent(true);
          }}
          className="space-y-3"
        >
          <input name="email" type="email" required placeholder="vous@entreprise.com" className="input" />
          <button className="btn btn-primary w-full justify-center">Recevoir un lien de connexion</button>
          {error && <p className="text-sm text-bad">{error}</p>}
        </form>
      )}
    </div>
  );
}
