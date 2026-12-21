-- Deshace supabase/reglas/proteger_listas.sql en lo que
-- toca el funcionamiento de la app: saca el disparador (las listas compartidas
-- vuelven a aceptar lo que mande cada celular) y la regla de lectura vuelve a
-- usar public.mis_comunidades(), como antes.
--
-- No vuelve a abrir lo demás (las funciones que no se pueden llamar sin
-- cuenta, la vista y la tabla viejas, las fechas de nacimiento fuera de la
-- lista): nada de eso cambia cómo funciona la app.
--
-- Lo corre el flujo "Proteger la base" (modo REVERTIR, o solo si la
-- comprobación después de APLICAR no sale bien).

drop trigger if exists proteger_listas on public.collections;

create or replace function public.mis_comunidades()
returns text[]
language sql
security definer
stable
set search_path = public, pg_temp
as $fn$
  select coalesce(array_agg(c->>'id'), '{}'::text[])
  from public.collections k, jsonb_array_elements(k.value) c
  where k.key = 'gb_comm_v2'
    and ( c->'members' ? (select auth.uid()::text)
       or c->>'admin' = (select auth.uid()::text)
       or coalesce(c->'admins','[]'::jsonb) ? (select auth.uid()::text) );
$fn$;
revoke all on function public.mis_comunidades() from public, anon;
grant execute on function public.mis_comunidades() to authenticated, service_role;

create or replace function public.puedo_ver(k text, v jsonb)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select k in ('gb_players_v2','gb_comm_v2','gb_courses_v2','gb_epoch')
      or split_part(k, ':', 2) = any (public.mis_comunidades())
      or (split_part(k, ':', 2) = 'libre' and public.mio_casual(v));
$fn$;
