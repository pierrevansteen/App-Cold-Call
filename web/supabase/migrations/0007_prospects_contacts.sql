-- Prospects : statut « À relancer » et approche commerciale suggérée par offre.

alter table public.prospect_companies drop constraint if exists prospect_companies_status_check;
alter table public.prospect_companies add constraint prospect_companies_status_check
  check (status in ('new','todo','contacted','follow_up','in_progress','meeting','won','lost','ignored'));

-- Approche commerciale suggérée par l'IA à partir de la description de l'offre
alter table public.job_offers add column if not exists approach text;
