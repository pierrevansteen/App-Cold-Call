-- Type de téléphone (mobile / fixe / autre) selon les plans de numérotation FR, BE, CH, LU.
-- Même logique que src/lib/phone.ts (cas de test partagés dans tests/phone.test.ts).

create or replace function public.phone_kind(raw text, country text) returns text
language plpgsql immutable set search_path = public as $$
declare s text; plus boolean; cc text; n text; nsn text;
begin
  if raw is null then return null; end if;
  -- premier numéro seulement (« 06… / 01… », « 06… ou 01… »), sans le « (0) » des formats internationaux
  s := regexp_replace(raw, '([;,/]| ou ).*$', '', 'i');
  s := trim(replace(s, '(0)', ''));
  plus := left(s, 1) = '+';
  s := regexp_replace(s, '\D', '', 'g');
  if s = '' then return null; end if;
  if plus then n := s;
  elsif left(s, 2) = '00' then n := substr(s, 3);
  else
    cc := case lower(coalesce(country, '')) when 'fr' then '33' when 'be' then '32' when 'ch' then '41' when 'lu' then '352' end;
    if cc is null then return null; end if;
    if cc = '352' then n := case when left(s, 3) = '352' and length(s) > 9 then s else '352' || s end; -- pas de 0 national au Luxembourg
    elsif left(s, 1) = '0' then n := cc || substr(s, 2);
    else return null;
    end if;
  end if;
  if left(n, 2) = '33' then nsn := substr(n, 3);
    return case when nsn ~ '^[67]\d{8}$' then 'mobile' when nsn ~ '^[1-59]\d{8}$' then 'fixe' else 'autre' end;
  elsif left(n, 3) = '352' then nsn := substr(n, 4);
    return case when nsn ~ '^6[2679][18]\d{6}$' then 'mobile' when nsn ~ '^[2-57-9]\d{3,9}$' then 'fixe' else 'autre' end;
  elsif left(n, 2) = '32' then nsn := substr(n, 3);
    return case when nsn ~ '^4[5-9]\d{7}$' then 'mobile' when nsn ~ '^[1-9]\d{7}$' then 'fixe' else 'autre' end;
  elsif left(n, 2) = '41' then nsn := substr(n, 3);
    return case when nsn ~ '^7[5-9]\d{7}$' then 'mobile' when nsn ~ '^(?:[2-6]\d|81|91)\d{7}$' then 'fixe' else 'autre' end;
  end if;
  return 'autre';
end $$;

-- Prospects Maps : type du téléphone tenu à jour par la base, quelle que soit l'origine du numéro
alter table public.maps_prospects add column if not exists phone_type text check (phone_type in ('mobile','fixe','autre'));

create or replace function public.set_phone_type() returns trigger
language plpgsql set search_path = public as $$
begin
  new.phone_type := phone_kind(new.phone, new.country);
  return new;
end $$;

drop trigger if exists set_phone_type on public.maps_prospects;
create trigger set_phone_type before insert or update of phone, country on public.maps_prospects
  for each row execute function public.set_phone_type();

update public.maps_prospects set phone_type = phone_kind(phone, country) where phone is not null;
create index if not exists maps_prospects_ws_phone_type on public.maps_prospects (workspace_id, phone_type);

-- Numéro WhatsApp de chaque utilisateur (Réglages › Intégrations › WhatsApp), au format international « +32470123456 ».
-- Chaque utilisateur ne voit et ne modifie que le sien (policy prof_self existante sur profiles).
alter table public.profiles add column if not exists whatsapp_number text
  check (whatsapp_number is null or whatsapp_number ~ '^\+\d{8,15}$');

-- Objectifs de message proposés au commercial quand il rédige un e-mail ou un WhatsApp avec l'IA (Réglages › IA)
alter table public.ai_settings add column if not exists message_goals text[] not null default
  array['Introduire FLUGIA','Confirmer un rendez-vous','Proposer une démo','Relancer après un appel','Relancer sans réponse','Envoyer une documentation','Remercier après un échange','Reprendre contact'];
