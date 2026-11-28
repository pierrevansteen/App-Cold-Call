"use client";
import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";

export function LoginForm() {
  const next = useSearchParams().get("next") ?? "/";
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const redirectTo = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL)
    return <Link href="/" className="btn btn-primary mt-6 w-full justify-center">Entrer en mode démo</Link>;

  return (
    <div className="mt-6 space-y-4">
      <button
        onClick={() => supabaseBrowser().auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectTo() } })}
        className="btn btn-ghost w-full justify-center"
      >
        Continuer avec Google
      </button>
      <div className="text-center text-xs text-muted">ou</div>
      {sent ? (
        <p className="rounded-xl bg-good-bg p-3 text-sm text-good">Lien de connexion envoyé. Vérifiez votre boîte mail.</p>
      ) : (
        <form
          action={async (f) => {
            const { error } = await supabaseBrowser().auth.signInWithOtp({ email: String(f.get("email")), options: { emailRedirectTo: redirectTo() } });
            if (error) setError(error.message);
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
