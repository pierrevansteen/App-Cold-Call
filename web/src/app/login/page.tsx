import { Suspense } from "react";
import { LoginForm } from "./LoginForm";

export default function Login() {
  return (
    <div className="grid min-h-screen place-items-center bg-softer p-6">
      <div className="card w-full max-w-sm p-8">
        <img src="/logo-flugia.svg" alt="FLUGIA" className="h-7" />
        <h1 className="mt-6 text-xl font-bold">Connexion à FLUGIA Appels</h1>
        <p className="mt-1 text-sm text-muted">Analyse et coaching de vos appels commerciaux.</p>
        <Suspense><LoginForm /></Suspense>
      </div>
    </div>
  );
}
