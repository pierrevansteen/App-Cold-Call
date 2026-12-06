-- Listes Maps : ne garder que les établissements qui ont un numéro de téléphone.
alter table public.maps_lists add column if not exists phone_only boolean not null default false;
