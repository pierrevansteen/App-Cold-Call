-- WhatsApp Business (API Cloud de Meta) — phase 1 : numéros, conversations, messages.
-- Plusieurs numéros par espace ; chaque numéro est attribué à des membres (les admins voient tout).
-- Logique d'intégration Meta adaptée de wacrm (github.com/ArnasDon/wacrm, licence MIT) : voir NOTICE.md.

-- ───────────── Numéros ─────────────
create table if not exists public.wa_numbers (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  label           text not null,                    -- « FLUGIA Belgique », « Commercial Maroc »…
  phone_number_id text not null unique,             -- identifiant Meta du numéro (un numéro = un seul espace)
  waba_id         text not null,                    -- compte WhatsApp Business (porte les modèles de messages)
  display_phone   text,                             -- renvoyé par Meta : « +32 470 12 34 56 »
  verified_name   text,
  quality_rating  text,                             -- GREEN / YELLOW / RED
  country         text,                             -- pays par défaut des numéros écrits sans indicatif
  status          text not null default 'active' check (status in ('active','error','disabled')),
  last_error      text,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists wa_numbers_ws on public.wa_numbers (workspace_id);

-- Jeton d'accès Meta, chiffré par l'app (AES-256-GCM, clé WHATSAPP_ENCRYPTION_KEY). Aucune policy : serveur uniquement.
create table if not exists public.wa_number_secrets (
  number_id        uuid primary key references public.wa_numbers(id) on delete cascade,
  access_token_enc text not null,
  updated_at       timestamptz not null default now()
);

-- Membres qui utilisent un numéro (boîte de réception, envois). Les admins et le propriétaire voient tous les numéros.
create table if not exists public.wa_number_members (
  number_id uuid not null references public.wa_numbers(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  primary key (number_id, user_id)
);

create or replace function public.wa_can_access(num uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from wa_numbers n
    where n.id = num
      and (is_admin(n.workspace_id)
           or (is_member(n.workspace_id)
               and exists(select 1 from wa_number_members m where m.number_id = n.id and m.user_id = auth.uid())))
  )
$$;

-- ───────────── Conversations ─────────────
create table if not exists public.wa_conversations (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  number_id        uuid not null references public.wa_numbers(id) on delete cascade,
  wa_id            text not null check (wa_id ~ '^\d{8,15}$'),  -- numéro du contact, chiffres seulement (32470123456)
  profile_name     text,                                       -- nom affiché sur son WhatsApp
  prospect_source  text check (prospect_source in ('recrutement','maps')),
  prospect_id      uuid,                                       -- prospect_companies.id ou maps_prospects.id
  contact_id       uuid references public.prospect_contacts(id) on delete set null,
  assigned_to      uuid references auth.users(id) on delete set null,
  status           text not null default 'open' check (status in ('open','closed')),
  unread_count     int not null default 0,
  last_message_at  timestamptz,
  last_inbound_at  timestamptz,                                -- ouvre la fenêtre de 24 h des messages libres
  last_outbound_at timestamptz,
  last_preview     text,
  last_direction   text check (last_direction in ('in','out')),
  created_at       timestamptz not null default now(),
  unique (number_id, wa_id)
);
create index if not exists wa_conv_ws_last on public.wa_conversations (workspace_id, last_message_at desc nulls last);
create index if not exists wa_conv_prospect on public.wa_conversations (workspace_id, prospect_source, prospect_id);

-- ───────────── Messages ─────────────
create table if not exists public.wa_messages (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  conversation_id uuid not null references public.wa_conversations(id) on delete cascade,
  direction       text not null check (direction in ('in','out')),
  wamid           text unique,                                 -- identifiant Meta du message
  kind            text not null default 'text' check (kind in (
                    'text','image','video','audio','document','sticker','location','contacts',
                    'template','interactive','button','reaction','unsupported')),
  body            text,
  media_id        text,
  media_mime      text,
  media_name      text,
  template_name   text,
  status          text not null default 'pending' check (status in ('pending','sent','delivered','read','failed','received')),
  error           text,
  sent_by         uuid references auth.users(id) on delete set null,
  ai_generated    boolean not null default false,
  created_at      timestamptz not null default now(),
  status_at       timestamptz
);
create index if not exists wa_msg_conv on public.wa_messages (conversation_id, created_at);
create index if not exists wa_msg_ws_time on public.wa_messages (workspace_id, created_at desc);

-- ───────────── Désinscriptions (« STOP ») ─────────────
-- Un contact qui écrit STOP ne reçoit plus ni campagne ni relance automatique.
create table if not exists public.wa_optouts (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  wa_id        text not null,
  reason       text,
  created_at   timestamptz not null default now(),
  primary key (workspace_id, wa_id)
);

-- Notifications : lien vers autre chose qu'un appel (conversation WhatsApp, campagne…)
alter table public.notifications add column if not exists link text;

-- ───────────── Rattachement d'un numéro entrant à un prospect ─────────────
-- Comparaison sur les 9 derniers chiffres (numéro national sans 0), mobiles d'abord.
create or replace function public.wa_find_prospect(ws uuid, digits text)
returns table(source text, prospect_id uuid, contact_id uuid, name text)
language sql stable security definer set search_path = public as $$
  (select 'recrutement'::text, c.company_id, c.id, c.full_name
     from prospect_contacts c
    where c.workspace_id = ws and length(digits) >= 8
      and (right(regexp_replace(coalesce(c.mobile, ''), '\D', '', 'g'), 9) = right(digits, 9)
           or right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 9) = right(digits, 9))
    order by (c.mobile is null)
    limit 1)
  union all
  (select 'maps'::text, p.id, null::uuid, p.name
     from maps_prospects p
    where p.workspace_id = ws and length(digits) >= 8
      and right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 9) = right(digits, 9)
    order by p.first_seen_at
    limit 1)
$$;
revoke execute on function public.wa_find_prospect(uuid, text) from public, anon, authenticated;

-- ───────────── Sécurité (RLS) ─────────────
alter table public.wa_numbers enable row level security;
alter table public.wa_number_secrets enable row level security;
alter table public.wa_number_members enable row level security;
alter table public.wa_conversations enable row level security;
alter table public.wa_messages enable row level security;
alter table public.wa_optouts enable row level security;

drop policy if exists wn_read on public.wa_numbers;
create policy wn_read on public.wa_numbers for select using (wa_can_access(id));
drop policy if exists wn_admin on public.wa_numbers;
create policy wn_admin on public.wa_numbers for all using (is_admin(workspace_id)) with check (is_admin(workspace_id));

drop policy if exists wnm_read on public.wa_number_members;
create policy wnm_read on public.wa_number_members for select using (wa_can_access(number_id));
drop policy if exists wnm_admin on public.wa_number_members;
create policy wnm_admin on public.wa_number_members for all
  using (exists(select 1 from wa_numbers n where n.id = number_id and is_admin(n.workspace_id)))
  with check (exists(select 1 from wa_numbers n where n.id = number_id and is_admin(n.workspace_id)));

drop policy if exists wc_rw on public.wa_conversations;
create policy wc_rw on public.wa_conversations for all using (wa_can_access(number_id)) with check (wa_can_access(number_id));

drop policy if exists wm_read on public.wa_messages;
create policy wm_read on public.wa_messages for select
  using (exists(select 1 from wa_conversations c where c.id = conversation_id and wa_can_access(c.number_id)));
-- écriture des messages : serveur uniquement (envoi via l'API Meta, webhook)

drop policy if exists wo_read on public.wa_optouts;
create policy wo_read on public.wa_optouts for select using (is_member(workspace_id));
drop policy if exists wo_admin on public.wa_optouts;
create policy wo_admin on public.wa_optouts for delete using (is_admin(workspace_id));
