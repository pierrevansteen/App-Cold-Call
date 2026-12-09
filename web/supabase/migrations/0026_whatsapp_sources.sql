-- WhatsApp Business — base de connaissances : sites internet et documents (PDF, Word, texte).
-- Une source produit un ou plusieurs textes dans wa_knowledge (une page de site = un texte), supprimés avec elle.
-- Suivi de l'abonnement des comptes WhatsApp Business à l'app Meta (sans lui, aucun message n'arrive).

create table if not exists public.wa_knowledge_sources (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id) on delete cascade,
  number_id      uuid references public.wa_numbers(id) on delete cascade,   -- null = tous les numéros
  kind           text not null check (kind in ('site','fichier')),
  url            text,                                                     -- site : adresse de départ
  name           text not null,                                            -- site : domaine ; fichier : nom du fichier
  status         text not null default 'pending' check (status in ('pending','ready','error')),
  pages          int not null default 0,
  chars          int not null default 0,
  last_synced_at timestamptz,
  last_error     text,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists wa_ks_ws on public.wa_knowledge_sources (workspace_id);

alter table public.wa_knowledge
  add column if not exists source_id uuid references public.wa_knowledge_sources(id) on delete cascade,
  add column if not exists url text;
create index if not exists wa_knowledge_source on public.wa_knowledge (source_id);

alter table public.wa_numbers
  add column if not exists subscribed_at timestamptz,          -- dernier abonnement réussi du compte WhatsApp à l'app
  add column if not exists subscription_error text;            -- dernière vérification en échec (null = OK)

alter table public.wa_knowledge_sources enable row level security;
drop policy if exists wks_read on public.wa_knowledge_sources;
create policy wks_read on public.wa_knowledge_sources for select using (is_member(workspace_id));
drop policy if exists wks_admin on public.wa_knowledge_sources;
create policy wks_admin on public.wa_knowledge_sources for all using (is_admin(workspace_id)) with check (is_admin(workspace_id));
