import { Connect } from "./Connect";

export default function ExtensionConnect() {
  return (
    <div className="grid min-h-screen place-items-center bg-softer p-6">
      <div className="card w-full max-w-md p-8 text-center">
        <img src="/logo-flugia.svg" alt="FLUGIA" className="mx-auto h-7" />
        <h1 className="mt-6 text-xl font-bold">Connecter l&apos;extension Chrome</h1>
        <Connect />
      </div>
    </div>
  );
}
