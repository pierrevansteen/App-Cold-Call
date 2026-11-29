"use client";
import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";

/** Retour du lien de connexion : lit la session dans l'URL, l'enregistre en cookie, puis entre dans l'app. */
export default function AuthDone() {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = params.get("next") ?? "/";
    const target = next.startsWith("/") ? next : "/";
    const sb = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { flowType: "implicit" },
    });
    const hash = new URLSearchParams(window.location.hash.slice(1));
    if (hash.get("error")) return setFailed(true);

    const go = () => window.location.replace(target);
    const { data: sub } = sb.auth.onAuthStateChange((_e, session) => {
      if (session) go();
    });
    sb.auth.getSession().then(({ data }) => {
      if (data.session) go();
      else setTimeout(() => sb.auth.getSession().then(({ data: d }) => (d.session ? go() : setFailed(true))), 2500);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return (
    <div className="grid min-h-screen place-items-center bg-softer p-6">
      <div className="card max-w-sm p-8 text-center">
        <img src="/logo-flugia.svg" alt="FLUGIA" className="mx-auto h-7" />
        {failed ? (
          <>
            <h1 className="mt-6 text-lg font-bold">Lien expiré</h1>
            <p className="mt-2 text-sm text-muted">Ce lien a expiré ou a déjà servi.</p>
            <a href="/login" className="btn btn-primary mx-auto mt-5">Recevoir un nouveau lien</a>{/* eslint-disable-line @next/next/no-html-link-for-pages */}
          </>
        ) : (
          <p className="mt-6 text-sm text-muted">Connexion en cours…</p>
        )}
      </div>
    </div>
  );
}
