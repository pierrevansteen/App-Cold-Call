-- Historique des changements de statut des prospects (Recrutement et Maps), pour Analytics › Prospection.
-- Alimenté par la base à chaque changement de statut, quelle que soit son origine (tableau, Kanban, fiche, automatisme).

create table if not exists public.prospect_status_events (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source       text not null check (source in ('recrutement','maps')),
  prospect_id  uuid not null,
  from_status  text,
  to_status    text not null,
  changed_by   uuid references auth.users(id) on delete set null,
  changed_at   timestamptz not null default now()
);
create index if not exists pse_ws_time on public.prospect_status_events (workspace_id, changed_at desc);
alter table public.prospect_status_events enable row level security;
drop policy if exists pse_read on public.prospect_status_events;
create policy pse_read on public.prospect_status_events for select using (is_member(workspace_id));
-- aucune policy d'écriture : seuls les déclencheurs ci-dessous écrivent

create or replace function public.log_prospect_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    insert into prospect_status_events(workspace_id, source, prospect_id, from_status, to_status, changed_by)
    values (new.workspace_id, tg_argv[0], new.id, old.status, new.status, auth.uid());
  end if;
  return new;
end $$;

drop trigger if exists log_status on public.prospect_companies;
create trigger log_status after update of status on public.prospect_companies
  for each row execute function public.log_prospect_status('recrutement');

drop trigger if exists log_status on public.maps_prospects;
create trigger log_status after update of status on public.maps_prospects
  for each row execute function public.log_prospect_status('maps');
