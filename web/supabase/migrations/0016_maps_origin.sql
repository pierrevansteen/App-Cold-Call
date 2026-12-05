-- Prospects Maps : source de chaque établissement et prise en charge du Maroc.
-- « scraping » : trouvé automatiquement (OpenStreetMap, sites web, Google…) ; « autre » : autre prospection (ajout manuel).
alter table public.maps_prospects add column if not exists origin text not null default 'scraping'
  check (origin in ('scraping','autre'));
update public.maps_prospects set origin = 'autre' where details->>'manual' = 'true' and origin = 'scraping';
create index if not exists maps_prospects_ws_origin on public.maps_prospects (workspace_id, origin);

-- Maroc (+212) dans le type de téléphone. Même logique que src/lib/phone.ts.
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
    cc := case lower(coalesce(country, '')) when 'fr' then '33' when 'be' then '32' when 'ch' then '41' when 'lu' then '352' when 'ma' then '212' end;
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
  elsif left(n, 3) = '212' then nsn := substr(n, 4);
    return case when nsn ~ '^[67]\d{8}$' then 'mobile' when nsn ~ '^5\d{8}$' then 'fixe' else 'autre' end;
  elsif left(n, 2) = '41' then nsn := substr(n, 3);
    return case when nsn ~ '^7[5-9]\d{7}$' then 'mobile' when nsn ~ '^(?:[2-6]\d|81|91)\d{7}$' then 'fixe' else 'autre' end;
  end if;
  return 'autre';
end $$;

update public.maps_prospects set phone_type = phone_kind(phone, country) where country = 'ma' and phone is not null;
