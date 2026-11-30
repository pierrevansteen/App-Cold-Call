-- Types d'appel : Vente, Support client, Interne, Collaboration, Autre (+ types perso)
-- La liste est réglable par espace ; « Vente » est toujours présent et alimente les analytics commerciales.
alter table public.ai_settings
  add column if not exists call_types text[] not null default
    array['Vente','Support client','Interne','Collaboration','Autre'];

alter table public.calls add column if not exists call_type text;
-- Les appels existants étaient tous analysés comme des appels de vente.
update public.calls set call_type = 'Vente' where call_type is null and status = 'ready';
create index if not exists calls_ws_type on public.calls(workspace_id, call_type);
