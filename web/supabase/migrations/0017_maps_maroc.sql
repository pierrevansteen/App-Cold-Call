-- Listes Maps : le Maroc rejoint les pays possibles.
alter table public.maps_lists drop constraint if exists maps_lists_country_check;
alter table public.maps_lists add constraint maps_lists_country_check check (country in ('be','fr','ch','lu','ma'));
