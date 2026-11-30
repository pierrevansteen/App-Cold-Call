import { PageHeader } from "@/components/PageHeader";
import { UploadForm } from "./UploadForm";
import { isDemo } from "@/lib/supabase/server";
import { extensionStatus, getAiSettings, getViewer } from "@/lib/data";

export default async function NewCall() {
  const v = (await getViewer())!;
  const [ext, ai] = await Promise.all([extensionStatus(v.user_id, v.workspace.id), getAiSettings(v.workspace.id)]);
  return (
    <>
      <PageHeader title="Enregistrer un appel" />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-6">
          {ext.connected ? (
            <span className="chip bg-good-bg text-good">Extension connectée</span>
          ) : (
            <span className="chip bg-soft text-cta">Recommandé</span>
          )}
          <h2 className="mt-3 text-lg font-bold">Avec l&apos;extension Chrome</h2>
          <ol className="mt-4 space-y-3 text-sm text-ink-2">
            <li><b>1.</b> <a href="/flugia-appels-extension.zip" download className="font-semibold text-cta underline">Téléchargez l&apos;extension</a> et décompressez-la.</li>
            <li><b>2.</b> Dans Chrome, ouvrez <code className="rounded bg-soft px-1">chrome://extensions</code>, activez le <b>Mode développeur</b> (en haut à droite), cliquez sur <b>Charger l&apos;extension non empaquetée</b> et choisissez le dossier décompressé.</li>
            <li><b>3.</b> Cliquez sur l&apos;icône FLUGIA (menu puzzle de Chrome) puis sur <b>Connecter mon compte</b>.</li>
            <li><b>4.</b> Ouvrez votre Google Meet, Teams ou Zoom dans Chrome et cliquez sur <b>Démarrer l&apos;enregistrement</b>.</li>
            <li><b>5.</b> À la fin de l&apos;appel, cliquez sur <b>Terminer</b> : l&apos;analyse arrive en quelques minutes.</li>
          </ol>
          <p className="mt-4 rounded-xl bg-softer p-3 text-xs text-muted">
            Prévenez toujours votre interlocuteur que l&apos;appel est enregistré. L&apos;extension affiche un rappel au démarrage.
          </p>
          {ext.connected ? (
            <p className="mt-5 text-sm text-ink-2">
              L&apos;extension est reliée à votre compte. Si elle affiche encore « Connectez votre compte »,{" "}
              <a href="/extension/connect" className="font-semibold text-cta underline">reconnectez-la ici</a>.
            </p>
          ) : (
            <a href="/extension/connect" className="btn btn-primary mt-5">Connecter l&apos;extension</a>
          )}
        </section>
        <section id="import" className="card p-6">
          <h2 className="text-lg font-bold">Importer un enregistrement</h2>
          <p className="mt-1 text-sm text-muted">MP3, M4A, WAV, WEBM ou MP4, 500 Mo maximum.</p>
          <UploadForm disabled={isDemo} callTypes={ai.call_types} />
        </section>
      </div>
    </>
  );
}
