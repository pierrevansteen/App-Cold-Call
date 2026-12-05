-- Prospects - Maps : connecteurs de découverte (SerpApi, Bright Data, GMaps Extractor, Octoparse),
-- lecture de sites par Crawl Brulee, priorité des connecteurs par pays et par liste.

alter table public.integrations drop constraint if exists integrations_provider_check;
alter table public.integrations add constraint integrations_provider_check check (provider in (
  'hubspot','pipedrive','salesforce','odoo','france_travail','adzuna','lusha','jooble','osm','google_places',
  'serpapi','brightdata','gmapsextractor','octoparse','crawlbrulee'));

-- Origine des coordonnées (« via SerpApi »…)
alter table public.maps_prospects drop constraint if exists maps_prospects_phone_source_check;
alter table public.maps_prospects add constraint maps_prospects_phone_source_check
  check (phone_source in ('osm','website','google','serpapi','brightdata','gmapsextractor','octoparse'));
alter table public.maps_prospects drop constraint if exists maps_prospects_email_source_check;
alter table public.maps_prospects add constraint maps_prospects_email_source_check
  check (email_source in ('osm','website','gmapsextractor'));

-- Avancement de la découverte (reprise le lendemain / le mois suivant) et connecteur prioritaire de la liste
alter table public.maps_lists add column if not exists discovery_state jsonb not null default '{}'::jsonb;
alter table public.maps_lists add column if not exists source_first text
  check (source_first in ('google_places','serpapi','brightdata','gmapsextractor','octoparse'));

-- Ordre des connecteurs par pays : { "ma": ["serpapi","brightdata",…], … } (absent = ordre par défaut)
create table if not exists public.maps_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  source_order jsonb not null default '{}'::jsonb,
  updated_at   timestamptz not null default now()
);
alter table public.maps_settings enable row level security;
drop policy if exists ms_read on public.maps_settings;
create policy ms_read on public.maps_settings for select using (is_member(workspace_id));
drop policy if exists ms_write on public.maps_settings;
create policy ms_write on public.maps_settings for all using (is_admin(workspace_id)) with check (is_admin(workspace_id));
