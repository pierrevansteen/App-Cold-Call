-- Jooble : source d'offres d'emploi supplémentaire, une clé gratuite par pays (fr, be, ch, lu).
--   integrations.provider     = 'jooble'
--   integrations.access_token = clés par pays en JSON, ex. {"fr":"…","be":"…"} (jamais renvoyé au navigateur)
--   integrations.config       = {"usage":{"fr":{"day":"2026-11-30","count":12}}} (quota : 100 requêtes / jour / clé)

alter table public.integrations drop constraint if exists integrations_provider_check;
alter table public.integrations add constraint integrations_provider_check
  check (provider in ('hubspot','pipedrive','salesforce','odoo','france_travail','adzuna','lusha','jooble'));

alter table public.job_offers drop constraint if exists job_offers_source_check;
alter table public.job_offers add constraint job_offers_source_check
  check (source in ('france_travail','adzuna','jooble'));
