-- Agendas connectés (Google Agenda, Microsoft 365 / Outlook), par utilisateur
create table if not exists public.calendar_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('google','microsoft')),
  email text not null,
  access_token text,
  refresh_token text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, provider, email)
);
alter table public.calendar_accounts enable row level security;
-- Jetons accessibles uniquement côté serveur (clé service) : aucune policy.
