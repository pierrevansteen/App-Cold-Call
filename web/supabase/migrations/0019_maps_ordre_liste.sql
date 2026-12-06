-- Listes Maps : ordre et sélection des sources propres à la liste (["osm","brightdata","serpapi",…]).
-- null = ordre du pays (Réglages › Intégrations). Remplace « connecteur prioritaire » (source_first), jamais utilisé.
alter table public.maps_lists add column if not exists source_order text[];
alter table public.maps_lists drop column if exists source_first;
