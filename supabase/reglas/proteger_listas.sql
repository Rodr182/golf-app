-- GolfBuddy: cada uno cambia solo lo que le corresponde en las listas que
-- comparten todos.
--
-- Hay cuatro filas que lee cualquier cuenta, porque la app las necesita: la
-- lista de comunidades (para buscarlas y postular), la de jugadores (para
-- mostrar nombres), el catálogo de canchas y el número de "época". Cada
-- celular guarda esas listas ENTERAS: lee la de la nube, le suma lo suyo y la
-- sube completa. Por eso la regla no puede mirar solo QUIÉN guarda: tiene que
-- mirar QUÉ cambió. Esto lo hace un disparador, antes de guardar:
--
--   Comunidades  - Sus administradores cambian lo que quieran de la suya.
--                - Cualquiera puede postular (o retirar su postulación),
--                  salir de una comunidad y dejar sugerencias firmadas con su
--                  nombre. Nada más.
--                - Una comunidad nueva tiene que quedar a nombre de quien la
--                  crea, con un id que no haya usado nadie.
--                - Nadie borra una comunidad sacándola de la lista.
--   Jugadores    - Cada uno cambia solo su propia ficha.
--                - La fecha de nacimiento, el correo y la contraseña no viajan
--                  en la lista compartida (el perfil toma la fecha de la
--                  cuenta de cada uno, que solo ve su dueño).
--   Canchas      - Solo el administrador de la app (privado.admins_app).
--   Época        - Solo el servidor.
--
-- Lo que no corresponde NO da error: se descarta en silencio y se guarda el
-- resto. Así nunca falla el guardado de alguien que hace lo normal con una
-- copia un poco vieja en el celular (cada celular reescribe estas listas al
-- sincronizar). Lo que hace el servidor (copias, flujos de GitHub, un arreglo
-- a mano en el SQL Editor) no pasa por estas reglas.
--
-- De paso:
--   - Las funciones de la API dejan de poder llamarse sin cuenta.
--   - mis_comunidades() pasa al esquema "privado", que la API no publica.
--   - La vista vieja community_money_list respeta los permisos de quien la
--     consulta, y la tabla vieja profiles muestra a cada uno solo la suya.
--
-- Cómo aplicarlo: con el flujo "Proteger la base" (modo APLICAR), que antes
-- comprueba sobre los datos de verdad, haciendo de cuenta que es cada persona,
-- que lo normal sigue funcionando; y si después de aplicarlo algo no sale como
-- debe, lo deshace solo (con deshacer_proteger_listas.sql, al lado).
--
-- No está en supabase/migrations/ a propósito: así nada la aplica sola, sin
-- pasar antes por las pruebas (supabase/pruebas/proteger_listas.sql).

create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;
-- La regla de lectura llama a privado.mis_comunidades() con los permisos de
-- quien consulta, así que la app necesita poder ENTRAR al esquema (no ver sus
-- tablas: eso no se da).
grant usage on schema privado to authenticated;

-- Quién administra la app (el catálogo de canchas). Lo llena el flujo con las
-- cuentas de APP_ADMIN_EMAILS (App.jsx), sin escribir correos en ningún lado.
create table if not exists privado.admins_app (
  user_id uuid primary key,
  agregado timestamptz not null default now()
);
revoke all on privado.admins_app from public, anon, authenticated;

-- Un número de versión (_rev) leído sin sorpresas: si no es un número, 0.
create or replace function privado.num(j jsonb)
returns numeric
language sql
immutable
set search_path = pg_catalog
as $fn$
  select case when jsonb_typeof(j) = 'number' then (j #>> '{}')::numeric else 0 end;
$fn$;

-- Una lista sin un id.
create or replace function privado.sin(lista jsonb, x text)
returns jsonb
language sql
immutable
set search_path = pg_catalog
as $fn$
  select coalesce(jsonb_agg(e order by i), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(lista) = 'array' then lista else '[]'::jsonb end)
       with ordinality t(e, i)
  where (e #>> '{}') is distinct from x;
$fn$;

-- Una lista, siempre como lista.
create or replace function privado.lista(j jsonb)
returns jsonb
language sql
immutable
set search_path = pg_catalog
as $fn$
  select case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end;
$fn$;

-- Lo que alguien que NO administra la comunidad puede cambiar en ella: parte
-- de la versión del servidor (o) y le suma solo eso, tomado de lo que mandó el
-- celular (n).
create or replace function privado.limpiar_comunidad(o jsonb, n jsonb, yo text)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog
as $fn$
declare
  r jsonb := o;
  apl jsonb := privado.lista(o->'applicants');
  apl_n jsonb := privado.lista(n->'applicants');
  soc jsonb := privado.lista(o->'members');
  soc_n jsonb := privado.lista(n->'members');
  blq jsonb := privado.lista(o->'blocked');
  sug jsonb := privado.lista(o->'sugerencias');
  nuevas jsonb;
begin
  -- Postular, o retirar la postulación: solo uno mismo.
  if (apl_n ? yo) and not (apl ? yo) and not (soc ? yo) and not (blq ? yo) then
    r := jsonb_set(r, '{applicants}', apl || to_jsonb(yo));
  elsif (apl ? yo) and not (apl_n ? yo) then
    r := jsonb_set(r, '{applicants}', privado.sin(apl, yo));
  end if;
  -- Salir de la comunidad: uno mismo.
  if (soc ? yo) and not (soc_n ? yo) then
    r := jsonb_set(r, '{members}', privado.sin(soc, yo));
  end if;
  -- Sugerencias nuevas, firmadas por uno mismo (hasta 3 por vez, de un largo
  -- razonable: que nadie pueda inflar la lista que descargan todos).
  select coalesce(jsonb_agg(s order by i), '[]'::jsonb) into nuevas
  from (select s, i
        from jsonb_array_elements(privado.lista(n->'sugerencias')) with ordinality t(s, i)
        where jsonb_typeof(s) = 'object' and s->>'de' = yo and s->>'id' is not null
          and length(s::text) <= 2000
          and not exists (select 1 from jsonb_array_elements(sug) x where x->>'id' = s->>'id')
        order by i
        limit 3) t;
  if jsonb_array_length(nuevas) > 0 then
    r := jsonb_set(r, '{sugerencias}', nuevas || sug);
  end if;
  -- La versión sube de a uno, y solo si de verdad cambió algo: nunca la que
  -- diga el celular. Si no, alguien podría mandar un número enorme y ganarle
  -- para siempre a los cambios del administrador.
  if r is distinct from o then
    r := jsonb_set(r, '{_rev}', to_jsonb(privado.num(o->'_rev') + 1));
  end if;
  return r;
end
$fn$;

-- La lista de comunidades que se va a guardar.
create or replace function privado.limpiar_comunidades(viejo jsonb, nuevo jsonb, yo text)
returns jsonb
language plpgsql
stable
set search_path = pg_catalog, public
as $fn$
declare
  porid jsonb;            -- lo que mandó el celular, por id (si un id se repite, vale el primero)
  salida jsonb := '[]'::jsonb;
  tal_cual int := 0;      -- cuántos elementos de lo que mandó el celular quedan tal cual
  creadas int := 0;       -- comunidades nuevas que entran en esta vez
  propias int;            -- comunidades que ya administra quien guarda
  o jsonb; n jsonb; r jsonb; cid text;
begin
  viejo := privado.lista(viejo);
  if jsonb_typeof(nuevo) is distinct from 'array' then return viejo; end if;
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into porid
  from (select distinct on (v->>'id') v->>'id' as k, v
        from jsonb_array_elements(nuevo) with ordinality t(v, i)
        where jsonb_typeof(v) = 'object' and v->>'id' is not null
        order by v->>'id', i) s;
  -- 1) Las que ya estaban, en el orden de antes.
  for o in select v from jsonb_array_elements(viejo) t(v) loop
    cid := o->>'id';
    n := case when cid is null then null else porid->cid end;
    if n is null then
      salida := salida || jsonb_build_array(o);   -- nadie borra una comunidad sacándola de la lista
      continue;
    end if;
    porid := porid - cid;
    if o->>'admin' = yo or privado.lista(o->'admins') ? yo then
      r := n - 'historico';                       -- sus administradores (el histórico va en su fila privada)
    else
      r := privado.limpiar_comunidad(o, n, yo);
    end if;
    if r = n then tal_cual := tal_cual + 1; end if;
    salida := salida || jsonb_build_array(r);
  end loop;
  -- 2) Las nuevas: a nombre de quien la crea y con un id que no usó nadie
  -- (ni siquiera una comunidad que ya no está pero dejó sus fechas). Con
  -- topes, para que nadie llene de basura la lista que descargan todos.
  select count(*) into propias from jsonb_array_elements(viejo) c where c->>'admin' = yo;
  for cid, n in select key, value from jsonb_each(porid) order by key loop
    if n->>'admin' = yo and cid ~ '^c[0-9]{6,20}$'
       and creadas < 2 and propias + creadas < 10 and length(n::text) <= 20000
       and not exists (select 1 from public.collections k where split_part(k.key, ':', 2) = cid) then
      r := n - 'historico';
      if r = n then tal_cual := tal_cual + 1; end if;
      salida := salida || jsonb_build_array(r);
      creadas := creadas + 1;
    end if;
  end loop;
  -- Si todo lo que mandó el celular quedó tal cual, se guarda tal cual.
  if tal_cual = jsonb_array_length(nuevo) and jsonb_array_length(salida) = jsonb_array_length(nuevo) then
    return nuevo;
  end if;
  return salida;
end
$fn$;

-- La ficha propia, como se guarda: sin correo, contraseña ni fecha de
-- nacimiento, y de un largo razonable (si no, queda la de antes). Si hubo que
-- sacarle algo, la versión sube uno para que el celular adopte la limpia.
create or replace function privado.ficha_propia(n jsonb, o jsonb)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog
as $fn$
declare
  r jsonb := n - 'email' - 'pass' - 'birth';
begin
  if length(r::text) > 4000 then
    return o;
  end if;
  if r is distinct from n then
    r := jsonb_set(r, '{_rev}', to_jsonb(privado.num(n->'_rev') + 1));
  end if;
  return r;
end
$fn$;

-- La lista de jugadores que se va a guardar.
create or replace function privado.limpiar_jugadores(viejo jsonb, nuevo jsonb, yo text)
returns jsonb
language plpgsql
stable
set search_path = pg_catalog
as $fn$
declare
  porid jsonb;
  salida jsonb := '[]'::jsonb;
  tal_cual int := 0;
  o jsonb; n jsonb; r jsonb; pid text;
begin
  viejo := privado.lista(viejo);
  if jsonb_typeof(nuevo) is distinct from 'array' then return viejo; end if;
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into porid
  from (select distinct on (v->>'id') v->>'id' as k, v
        from jsonb_array_elements(nuevo) with ordinality t(v, i)
        where jsonb_typeof(v) = 'object' and v->>'id' is not null
        order by v->>'id', i) s;
  for o in select v from jsonb_array_elements(viejo) t(v) loop
    pid := o->>'id';
    n := case when pid is null then null else porid->pid end;
    if n is null then
      salida := salida || jsonb_build_array(o);   -- nadie borra una ficha sacándola de la lista
      continue;
    end if;
    porid := porid - pid;
    if pid = yo then
      r := privado.ficha_propia(n, o);            -- la propia: la cambia su dueño
    else
      r := o;                                     -- la ajena queda como estaba, versión incluida
    end if;
    if r = n then tal_cual := tal_cual + 1; end if;
    salida := salida || jsonb_build_array(r);
  end loop;
  -- Una ficha nueva: solo la propia (la primera vez que alguien entra).
  n := case when yo is null then null else porid->yo end;
  if n is not null then
    r := privado.ficha_propia(n, null);
    if r is not null then
      if r = n then tal_cual := tal_cual + 1; end if;
      salida := salida || jsonb_build_array(r);
    end if;
  end if;
  if tal_cual = jsonb_array_length(nuevo) and jsonb_array_length(salida) = jsonb_array_length(nuevo) then
    return nuevo;
  end if;
  return salida;
end
$fn$;

-- El disparador. SECURITY DEFINER para poder leer privado.admins_app y la
-- tabla entera (lo de las comunidades que ya no están); vive en "privado",
-- que la API no publica, así que nadie lo puede llamar por su cuenta.
create or replace function privado.proteger_listas()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  yo text;
  viejo jsonb;
begin
  if new.key not in ('gb_epoch', 'gb_courses_v2', 'gb_comm_v2', 'gb_players_v2') then
    return new;
  end if;
  -- Solo se cuida lo que mandan los celulares (las sesiones de la app).
  if coalesce((select auth.role()), '') not in ('authenticated', 'anon') then
    return new;
  end if;
  yo := (select auth.uid())::text;
  if tg_op = 'UPDATE' then
    viejo := old.value;
  elsif exists (select 1 from public.collections c where c.key = new.key) then
    return new;   -- un "upsert" sobre una fila que ya existe: sigue como UPDATE y se revisa ahí
  end if;
  if new.key = 'gb_epoch' then
    raise exception 'El número de época lo cambia solo el servidor.' using errcode = '42501';
  elsif new.key = 'gb_courses_v2' then
    if yo is null or not exists (select 1 from privado.admins_app a where a.user_id::text = yo) then
      if viejo is null then
        raise exception 'El catálogo de canchas lo cambia solo el administrador de la app.' using errcode = '42501';
      end if;
      new.value := viejo;
    end if;
  elsif new.key = 'gb_comm_v2' then
    new.value := privado.limpiar_comunidades(coalesce(viejo, '[]'::jsonb), new.value, yo);
  else
    new.value := privado.limpiar_jugadores(coalesce(viejo, '[]'::jsonb), new.value, yo);
  end if;
  return new;
end
$fn$;

drop trigger if exists proteger_listas on public.collections;
create trigger proteger_listas
  before insert or update on public.collections
  for each row execute function privado.proteger_listas();

-- A qué comunidades pertenece quien pregunta. Igual que antes, pero en
-- "privado": la regla la sigue usando y la API ya no la publica.
create or replace function privado.mis_comunidades()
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

create or replace function public.puedo_ver(k text, v jsonb)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $fn$
  select k in ('gb_players_v2','gb_comm_v2','gb_courses_v2','gb_epoch')
      or split_part(k, ':', 2) = any (privado.mis_comunidades())
      or (split_part(k, ':', 2) = 'libre' and public.mio_casual(v));
$fn$;

drop function if exists public.mis_comunidades();

-- Permisos de las funciones: nada en "privado" para nadie, salvo lo que usa la regla.
revoke all on all functions in schema privado from public, anon, authenticated;
grant execute on function privado.mis_comunidades() to authenticated;

-- Ninguna función de la API se puede llamar sin cuenta. Las de la regla de
-- lectura, sí con cuenta. Las viejas con poderes del dueño (de un diseño
-- anterior que la app ya no usa), con nadie.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as firma, p.proname, p.prosecdef
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon', f.firma);
    if f.proname in ('puedo_ver', 'mio_casual') then
      execute format('grant execute on function %s to authenticated, service_role', f.firma);
    elsif f.prosecdef then
      execute format('revoke execute on function %s from authenticated', f.firma);
      execute format('grant execute on function %s to service_role', f.firma);
    end if;
  end loop;
end $$;

-- La vista vieja (vacía, de aquel diseño anterior): que respete los permisos
-- de quien la consulta, y nada para quien no tiene cuenta.
do $$
begin
  if to_regclass('public.community_money_list') is not null then
    execute 'alter view public.community_money_list set (security_invoker = true)';
    execute 'revoke all on public.community_money_list from anon';
  end if;
end $$;

-- La tabla vieja de perfiles: cada uno ve solo el suyo.
do $$
begin
  if to_regclass('public.profiles') is not null then
    execute 'drop policy if exists "profiles read" on public.profiles';
    execute 'drop policy if exists "profiles read own" on public.profiles';
    execute 'create policy "profiles read own" on public.profiles for select to authenticated using (id = (select auth.uid()))';
    execute 'revoke all on public.profiles from anon';
  end if;
end $$;

-- Antes de sacarlas: la fecha que estaba solo en la lista pasa a la cuenta de
-- su dueño (de ahí la toma su perfil), así nadie la pierde. Solo si la cuenta
-- no tiene ya una, y solo si es una fecha (AAAA-MM-DD). Las de jugadores sin
-- cuenta no tienen adónde ir y no las muestra ninguna pantalla (quedan en las
-- copias).
update auth.users u
set raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('birth', f.birth)
from (select distinct on (p->>'id') p->>'id' as id, p->>'birth' as birth
        from public.collections k, jsonb_array_elements(k.value) p
       where k.key = 'gb_players_v2' and jsonb_typeof(k.value) = 'array'
         and jsonb_typeof(p) = 'object' and jsonb_typeof(p->'birth') = 'string'
         and p->>'birth' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       order by p->>'id', coalesce(p->>'_deleted', '') = 'true') f
where u.id::text = f.id
  and coalesce(u.raw_user_meta_data->>'birth', '') = '';

-- Las fechas de nacimiento salen de la lista compartida (una sola vez; de
-- ahí en adelante no vuelven a entrar). La versión sube para que cada celular
-- adopte la ficha sin la fecha.
update public.collections k
set value = (
  select coalesce(jsonb_agg(
           case when jsonb_typeof(p) = 'object' and p ? 'birth'
                then (p - 'birth') || jsonb_build_object('_rev', privado.num(p->'_rev') + 1)
                else p end
           order by i), '[]'::jsonb)
  from jsonb_array_elements(k.value) with ordinality t(p, i))
where k.key = 'gb_players_v2' and jsonb_typeof(k.value) = 'array'
  and exists (select 1 from jsonb_array_elements(k.value) p where jsonb_typeof(p) = 'object' and p ? 'birth');
