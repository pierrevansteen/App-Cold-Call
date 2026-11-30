-- Intégration Odoo (connexion par clé API) : paramètres de connexion en JSON
alter table public.integrations drop constraint if exists integrations_provider_check;
alter table public.integrations add constraint integrations_provider_check
  check (provider in ('hubspot','pipedrive','salesforce','odoo'));
alter table public.integrations add column if not exists config jsonb not null default '{}';
alter table public.calls add column if not exists odoo_synced_at timestamptz;
