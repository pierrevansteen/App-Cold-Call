-- Prospects - Facebook : à partir de l'URL d'un post public, on récupère les commentaires (Apify),
-- l'IA ne garde que les entreprises / professionnels, on trouve leur site, leur page LinkedIn et une adresse
-- générique (info@, contact@…), puis l'IA prépare un message que le commercial valide avant tout envoi.
-- Les particuliers sont écartés dès le tri et ne sont jamais enregistrés.

alter table public.integrations drop constraint if exists integrations_provider_check;
alter table public.integrations add constraint integrations_provider_check check (provider in (
  'hubspot','pipedrive','salesforce','odoo','france_travail','adzuna','lusha','jooble','osm','google_places',
  'serpapi','brightdata','gmapsextractor','octoparse','crawlbrulee','apify'));

create table if not exists public.fb_imports (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  post_url        text not null,
  topic           text,                                   -- sujet du post (saisi ou lu par Apify), pour l'IA
  share_link      text,                                   -- lien à glisser dans les messages (page, prise de rendez-vous…)
  country         text not null default 'be' check (country in ('be','fr','ch','lu','ma')),  -- pays des recherches Google
  sender_name     text,                                   -- signature des messages
  status          text not null default 'extraction'
                  check (status in ('extraction','tri','enrichissement','redaction','termine','erreur')),
  comments_run_id text,                                   -- exécution Apify des commentaires
  search_run_id   text,                                   -- exécution Apify de la recherche Google
  comments_total  int not null default 0,
  pros_kept       int not null default 0,
  individuals_skipped int not null default 0,
  last_error      text,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists fb_imports_ws on public.fb_imports (workspace_id, created_at desc);

create table if not exists public.fb_leads (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id) on delete cascade,
  import_id      uuid not null references public.fb_imports(id) on delete cascade,
  author_name    text not null,
  author_url     text,                                    -- profil ou page Facebook de l'auteur du commentaire
  comment_text   text,                                    -- contexte pour l'IA, jamais cité dans le message
  business_name  text not null,
  activity       text,                                    -- « agence immobilière », « cabinet comptable »…
  city           text,
  website        text,
  linkedin_url   text,                                    -- page LinkedIn de l'entreprise
  email          text,                                    -- adresse générique uniquement (info@, contact@…)
  enrich_status  text not null default 'pending' check (enrich_status in ('pending','done')),
  draft_subject  text,
  draft_body     text,
  linkedin_note  text,                                    -- version courte pour une invitation LinkedIn
  status         text not null default 'a_valider' check (status in ('a_valider','envoye','ecarte')),
  sent_channel   text check (sent_channel in ('email','linkedin','site')),
  sent_at        timestamptz,
  created_at     timestamptz not null default now(),
  unique (import_id, author_name)
);
create index if not exists fb_leads_import on public.fb_leads (import_id, created_at);

alter table public.fb_imports enable row level security;
drop policy if exists fbi_rw on public.fb_imports;
create policy fbi_rw on public.fb_imports for all using (is_member(workspace_id)) with check (is_member(workspace_id));

alter table public.fb_leads enable row level security;
drop policy if exists fbl_rw on public.fb_leads;
create policy fbl_rw on public.fb_leads for all using (is_member(workspace_id)) with check (is_member(workspace_id));
