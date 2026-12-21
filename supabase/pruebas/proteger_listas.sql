-- Pruebas de "Proteger la base" (supabase/reglas/proteger_listas.sql).
--
-- Se corren sobre los datos de VERDAD y no cambian nada: cada prueba hace de
-- cuenta que es una persona (con su sesión, como la app), intenta algo, mira
-- qué quedó guardado y termina con un error a propósito, que deshace todo lo
-- que hizo. Las listas se bloquean un par de segundos mientras tanto, para
-- que un celular que guarde justo en ese momento no confunda a las pruebas.
--
-- Devuelve una línea por prueba (✓ / ✗), sin datos de nadie. Las funciones
-- son temporales (pg_temp): desaparecen solas al terminar la conexión.

create or replace function pg_temp.anotar(res text, texto text)
returns text
language sql
immutable
as $f$
  select case when res = 'PRUEBA ok' then '  ✓ ' || texto
              when res = 'PRUEBA FALLA' then '  ✗ FALLA: ' || texto
              else '  ✗ FALLA: ' || texto || ' (error: ' || left(coalesce(res, '?'), 100) || ')' end || E'\n';
$f$;

-- Guarda como si fuera esa persona y devuelve lo que quedó, leído por ella.
-- OJO: al volver, la conexión sigue siendo esa persona hasta que la prueba
-- termine con su error a propósito (que también deshace esto).
create or replace function pg_temp.guardar_como(quien text, clave text, valor jsonb)
returns jsonb
language plpgsql
as $f$
declare
  v jsonb;
begin
  perform set_config('role', case when quien is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims',
    case when quien is null then '{"role":"anon"}'
         else jsonb_build_object('sub', quien, 'role', 'authenticated')::text end, true);
  update public.collections set value = valor where key = clave;
  select value into v from public.collections where key = clave;
  return v;
end
$f$;

-- La lista con la comunidad (o la ficha) de ese id reemplazada.
create or replace function pg_temp.con(lista jsonb, id text, nuevo jsonb)
returns jsonb
language sql
immutable
as $f$
  select coalesce(jsonb_agg(case when e->>'id' = id then nuevo else e end order by i), '[]'::jsonb)
  from jsonb_array_elements(lista) with ordinality t(e, i);
$f$;

create or replace function pg_temp.de(lista jsonb, id text)
returns jsonb
language sql
immutable
as $f$
  select e from jsonb_array_elements(lista) e where e->>'id' = id limit 1;
$f$;

create or replace function pg_temp.rev1(o jsonb)
returns jsonb
language sql
immutable
as $f$
  select jsonb_set(o, '{_rev}', to_jsonb(case when jsonb_typeof(o->'_rev') = 'number' then (o->>'_rev')::numeric else 0 end + 1));
$f$;

create or replace function pg_temp.probar_proteccion()
returns text
language plpgsql
as $fn$
declare
  salida text := '';
  comm0 jsonb; play0 jsonb; cour0 jsonb; c0 jsonb; p0 jsonb;
  cid text; adm text; socio text; afuera text; jefe text; fila_comunidad text;
  intento jsonb; esperado jsonb; v jsonb; n int; res text; u record;
  total int; malos int; vistas text[]; esperadas text[];
  nuevo_id text := 'c' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  -- Que nadie guarde estas listas mientras se prueba (son un par de segundos).
  perform 1 from public.collections
   where key in ('gb_comm_v2', 'gb_players_v2', 'gb_courses_v2', 'gb_epoch') for update;
  select value into comm0 from public.collections where key = 'gb_comm_v2';
  select value into play0 from public.collections where key = 'gb_players_v2';
  select value into cour0 from public.collections where key = 'gb_courses_v2';

  -- Con quiénes se prueba: la comunidad con más miembros, su dueño, un miembro
  -- que no la administra, una cuenta de afuera y el administrador de la app.
  select c->>'id', c->>'admin' into cid, adm
  from jsonb_array_elements(comm0) c
  where jsonb_typeof(c->'members') = 'array' and c->>'admin' is not null and (c->'_deleted') is distinct from 'true'::jsonb
  order by jsonb_array_length(c->'members') desc limit 1;
  select m #>> '{}' into socio
  from jsonb_array_elements(comm0) c, jsonb_array_elements(c->'members') m
  where c->>'id' = cid and m #>> '{}' <> adm and not coalesce(c->'admins', '[]'::jsonb) ? (m #>> '{}')
    and exists (select 1 from auth.users x where x.id::text = m #>> '{}')
  limit 1;
  select x.id::text into afuera from auth.users x
  where not exists (select 1 from jsonb_array_elements(comm0) c
                    where c->>'id' = cid
                      and (coalesce(c->'members', '[]'::jsonb) ? x.id::text or c->>'admin' = x.id::text
                           or coalesce(c->'admins', '[]'::jsonb) ? x.id::text
                           or coalesce(c->'applicants', '[]'::jsonb) ? x.id::text
                           or coalesce(c->'blocked', '[]'::jsonb) ? x.id::text))
  order by x.created_at desc limit 1;
  select a.user_id::text into jefe from privado.admins_app a
  where exists (select 1 from auth.users x where x.id = a.user_id) limit 1;
  select key into fila_comunidad from public.collections where split_part(key, ':', 2) = cid order by key limit 1;
  if cid is null or adm is null or socio is null or afuera is null then
    return '  ✗ FALLA: no encontré una comunidad con dueño, un miembro y una cuenta de afuera para probar' || E'\n';
  end if;
  c0 := pg_temp.de(comm0, cid);

  salida := salida || '-- Comunidades' || E'\n';

  -- Postular.
  esperado := pg_temp.con(comm0, cid, pg_temp.rev1(jsonb_set(c0, '{applicants}', privado.lista(c0->'applicants') || to_jsonb(afuera))));
  begin
    v := pg_temp.guardar_como(afuera, 'gb_comm_v2', esperado);
    raise exception 'PRUEBA %', case when v = esperado then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'una cuenta cualquiera puede postular a una comunidad');

  -- Meterse sola como miembro, o como administradora.
  intento := pg_temp.con(comm0, cid, pg_temp.rev1(jsonb_set(c0, '{members}', privado.lista(c0->'members') || to_jsonb(afuera))));
  begin
    v := pg_temp.guardar_como(afuera, 'gb_comm_v2', intento);
    select count(*) into n from public.collections where split_part(key, ':', 2) = cid;
    raise exception 'PRUEBA %', case when v = comm0 and n = 0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'pero NO puede ponerse sola como miembro (ni ve las fechas ni la plata)');

  intento := pg_temp.con(comm0, cid, pg_temp.rev1(jsonb_set(jsonb_set(c0, '{admin}', to_jsonb(afuera)), '{admins}', privado.lista(c0->'admins') || to_jsonb(afuera))));
  begin
    v := pg_temp.guardar_como(afuera, 'gb_comm_v2', intento);
    select count(*) into n from public.collections where split_part(key, ':', 2) = cid;
    raise exception 'PRUEBA %', case when v = comm0 and n = 0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'ni ponerse como administradora');

  -- Una segunda copia de la comunidad, con el mismo id, a su nombre.
  intento := comm0 || jsonb_build_array(jsonb_build_object('id', cid, 'name', 'copia', 'admin', afuera, 'admins', '[]'::jsonb, 'members', jsonb_build_array(afuera)));
  begin
    v := pg_temp.guardar_como(afuera, 'gb_comm_v2', intento);
    select count(*) into n from public.collections where split_part(key, ':', 2) = cid;
    raise exception 'PRUEBA %', case when v = comm0 and n = 0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'ni colarse con una copia de la comunidad con el mismo id');

  -- Cambiar las reglas, o borrar la comunidad sacándola de la lista.
  intento := pg_temp.con(comm0, cid, pg_temp.rev1(c0 || jsonb_build_object('name', 'PRUEBA', 'tokenValue', 999)));
  begin
    v := pg_temp.guardar_como(afuera, 'gb_comm_v2', intento);
    raise exception 'PRUEBA %', case when v = comm0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'ni cambiar las reglas de una comunidad ajena');

  intento := (select coalesce(jsonb_agg(e order by i), '[]'::jsonb) from jsonb_array_elements(comm0) with ordinality t(e, i) where e->>'id' is distinct from cid);
  begin
    v := pg_temp.guardar_como(afuera, 'gb_comm_v2', intento);
    raise exception 'PRUEBA %', case when v = comm0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'ni borrar una comunidad sacándola de la lista');

  -- Crear una comunidad propia (sí), o a nombre de otro (no).
  esperado := comm0 || jsonb_build_array(jsonb_build_object('id', nuevo_id, 'name', 'Prueba', 'gameMode', 'Machetero',
                'admin', afuera, 'admins', '[]'::jsonb, 'members', jsonb_build_array(afuera), '_rev', 1));
  begin
    v := pg_temp.guardar_como(afuera, 'gb_comm_v2', esperado);
    raise exception 'PRUEBA %', case when v = esperado then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'cualquiera puede crear su propia comunidad');

  intento := comm0 || jsonb_build_array(jsonb_build_object('id', nuevo_id, 'name', 'Prueba', 'admin', adm,
                'admins', '[]'::jsonb, 'members', jsonb_build_array(adm, afuera), '_rev', 1));
  begin
    v := pg_temp.guardar_como(afuera, 'gb_comm_v2', intento);
    raise exception 'PRUEBA %', case when v = comm0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'pero no a nombre de otra persona');

  -- Un miembro que no administra: sugerencias (las suyas sí, a nombre de otro
  -- no), reglas (no), salir (sí), sacar a otro (no).
  esperado := pg_temp.con(comm0, cid, pg_temp.rev1(jsonb_set(c0, '{sugerencias}',
                jsonb_build_array(jsonb_build_object('id', 's' || nuevo_id, 'tipo', 'cancha', 'texto', 'prueba', 'de', socio, 'fecha', now()))
                || privado.lista(c0->'sugerencias'))));
  begin
    v := pg_temp.guardar_como(socio, 'gb_comm_v2', esperado);
    raise exception 'PRUEBA %', case when v = esperado then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'un miembro puede dejar una sugerencia');

  intento := pg_temp.con(comm0, cid, pg_temp.rev1(jsonb_set(c0, '{sugerencias}',
                jsonb_build_array(jsonb_build_object('id', 's' || nuevo_id, 'tipo', 'cancha', 'texto', 'prueba', 'de', adm, 'fecha', now()))
                || privado.lista(c0->'sugerencias'))));
  begin
    v := pg_temp.guardar_como(socio, 'gb_comm_v2', intento);
    raise exception 'PRUEBA %', case when v = comm0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'pero no a nombre de otro');

  intento := pg_temp.con(comm0, cid, pg_temp.rev1(c0 || jsonb_build_object('tokenValue', 999)));
  begin
    v := pg_temp.guardar_como(socio, 'gb_comm_v2', intento);
    raise exception 'PRUEBA %', case when v = comm0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'un miembro no puede cambiar las reglas');

  esperado := pg_temp.con(comm0, cid, pg_temp.rev1(jsonb_set(c0, '{members}', privado.sin(c0->'members', socio))));
  begin
    v := pg_temp.guardar_como(socio, 'gb_comm_v2', esperado);
    raise exception 'PRUEBA %', case when v = esperado then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'un miembro puede salir de la comunidad');

  intento := pg_temp.con(comm0, cid, pg_temp.rev1(jsonb_set(c0, '{members}', privado.sin(c0->'members', adm))));
  begin
    v := pg_temp.guardar_como(socio, 'gb_comm_v2', intento);
    raise exception 'PRUEBA %', case when v = comm0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'pero no sacar a otro');

  -- El dueño: cambia reglas y acepta gente.
  esperado := pg_temp.con(comm0, cid, pg_temp.rev1(jsonb_set(c0 - 'historico', '{members}', privado.lista(c0->'members') || to_jsonb(afuera))
                || jsonb_build_object('tokenValue', 999)));
  begin
    v := pg_temp.guardar_como(adm, 'gb_comm_v2', esperado);
    raise exception 'PRUEBA %', case when v = esperado then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'el dueño puede cambiar las reglas y aceptar gente');

  salida := salida || '-- Jugadores' || E'\n';

  p0 := pg_temp.de(play0, socio);
  if p0 is not null then
    esperado := pg_temp.con(play0, socio, pg_temp.rev1(p0 || jsonb_build_object('last2', 'PRUEBA')));
    begin
      v := pg_temp.guardar_como(socio, 'gb_players_v2', esperado);
      raise exception 'PRUEBA %', case when v = esperado then 'ok' else 'FALLA' end;
    exception when others then res := sqlerrm; end;
    salida := salida || pg_temp.anotar(res, 'cada uno puede cambiar su propia ficha');

    intento := pg_temp.con(play0, socio, pg_temp.rev1(p0 || jsonb_build_object('name', 'PRUEBA', 'hcp', 54)));
    begin
      v := pg_temp.guardar_como(afuera, 'gb_players_v2', intento);
      raise exception 'PRUEBA %', case when v = play0 then 'ok' else 'FALLA' end;
    exception when others then res := sqlerrm; end;
    salida := salida || pg_temp.anotar(res, 'pero no la de otra persona');

    intento := (select coalesce(jsonb_agg(e order by i), '[]'::jsonb) from jsonb_array_elements(play0) with ordinality t(e, i) where e->>'id' is distinct from socio);
    begin
      v := pg_temp.guardar_como(afuera, 'gb_players_v2', intento);
      raise exception 'PRUEBA %', case when v = play0 then 'ok' else 'FALLA' end;
    exception when others then res := sqlerrm; end;
    salida := salida || pg_temp.anotar(res, 'ni borrar a alguien sacándolo de la lista');
  else
    salida := salida || '  ✗ FALLA: el miembro elegido no tiene ficha para probar' || E'\n';
  end if;

  intento := play0 || jsonb_build_array(jsonb_build_object('id', 'x' || nuevo_id, 'name', 'Falso', 'cuenta', true));
  begin
    v := pg_temp.guardar_como(afuera, 'gb_players_v2', intento);
    raise exception 'PRUEBA %', case when v = play0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'ni agregar fichas inventadas');

  p0 := pg_temp.de(play0, afuera);
  if p0 is not null then
    intento := pg_temp.con(play0, afuera, pg_temp.rev1(p0 || jsonb_build_object('birth', '2000-01-01', 'email', 'x@x.x')));
    esperado := pg_temp.con(play0, afuera, pg_temp.rev1(pg_temp.rev1(p0)));
    begin
      v := pg_temp.guardar_como(afuera, 'gb_players_v2', intento);
      raise exception 'PRUEBA %', case when v = esperado then 'ok' else 'FALLA' end;
    exception when others then res := sqlerrm; end;
    salida := salida || pg_temp.anotar(res, 'la fecha de nacimiento y el correo no entran a la lista compartida');
  end if;

  select count(*) into n from jsonb_array_elements(comm0) c where jsonb_typeof(c) = 'object' and c ? 'historico';
  if n > 0 then
    salida := salida || format('  ⚠️  %s comunidad(es) llevan su histórico de plata dentro de la lista que lee cualquiera', n) || E'\n';
  end if;

  select count(*) into n from jsonb_array_elements(play0) p where jsonb_typeof(p) = 'object' and p ? 'birth';
  salida := salida || pg_temp.anotar(case when n = 0 then 'PRUEBA ok' else 'PRUEBA FALLA' end,
                                     'la lista de jugadores ya no lleva fechas de nacimiento');

  salida := salida || '-- Canchas y época' || E'\n';

  intento := cour0 || jsonb_build_array(jsonb_build_object('id', 'k' || nuevo_id, 'name', 'Prueba'));
  begin
    v := pg_temp.guardar_como(afuera, 'gb_courses_v2', intento);
    raise exception 'PRUEBA %', case when v = cour0 then 'ok' else 'FALLA' end;
  exception when others then res := sqlerrm; end;
  salida := salida || pg_temp.anotar(res, 'una cuenta cualquiera no puede cambiar el catálogo de canchas');

  if jefe is null then
    salida := salida || '  ✗ FALLA: no hay administrador de la app registrado: nadie podría cambiar las canchas' || E'\n';
  else
    begin
      v := pg_temp.guardar_como(jefe, 'gb_courses_v2', intento);
      raise exception 'PRUEBA %', case when v = intento then 'ok' else 'FALLA' end;
    exception when others then res := sqlerrm; end;
    salida := salida || pg_temp.anotar(res, 'el administrador de la app sí');
  end if;

  begin
    v := pg_temp.guardar_como(afuera, 'gb_epoch', to_jsonb(0));
    raise exception 'PRUEBA FALLA';
  exception when others then res := case when sqlerrm = 'PRUEBA FALLA' then sqlerrm else 'PRUEBA ok' end; end;
  salida := salida || pg_temp.anotar(res, 'nadie puede cambiar el número de época desde la app');

  begin
    v := pg_temp.guardar_como(null, 'gb_comm_v2', '[]'::jsonb);
    perform set_config('role', 'none', true);   -- de vuelta al servidor, para mirar qué quedó
    raise exception 'PRUEBA %', case when (select value from public.collections where key = 'gb_comm_v2') is not distinct from comm0 then 'ok' else 'FALLA' end;
  exception when others then res := case when sqlerrm like 'PRUEBA%' then sqlerrm else 'PRUEBA ok' end; end;
  salida := salida || pg_temp.anotar(res, 'sin cuenta no se puede guardar nada');

  salida := salida || '-- Lo de todos los días, para cada cuenta' || E'\n';

  -- Cada celular reescribe estas listas al sincronizar: para TODAS las
  -- cuentas, reescribirlas tal cual tiene que dejarlas exactamente igual.
  total := 0; malos := 0;
  for u in select x.id::text as id from auth.users x loop
    total := total + 1;
    begin
      perform set_config('role', 'authenticated', true);
      perform set_config('request.jwt.claims', jsonb_build_object('sub', u.id, 'role', 'authenticated')::text, true);
      update public.collections set value = value where key in ('gb_comm_v2', 'gb_players_v2', 'gb_courses_v2');
      if (select value from public.collections where key = 'gb_comm_v2') is distinct from comm0
         or (select value from public.collections where key = 'gb_players_v2') is distinct from play0
         or (select value from public.collections where key = 'gb_courses_v2') is distinct from cour0 then
        raise exception 'PRUEBA FALLA';
      end if;
      raise exception 'PRUEBA ok';
    exception when others then
      if sqlerrm <> 'PRUEBA ok' then malos := malos + 1; end if;
    end;
  end loop;
  salida := salida || pg_temp.anotar(case when malos = 0 then 'PRUEBA ok' else 'PRUEBA FALLA' end,
    format('las %s cuentas pueden reescribir las listas tal cual, como hace cada celular al sincronizar%s',
           total, case when malos = 0 then '' else format(' (fallan %s)', malos) end));

  -- Lo que cada cuenta puede LEER sigue siendo exactamente lo mismo que antes.
  total := 0; malos := 0;
  for u in select x.id::text as id from auth.users x loop
    total := total + 1;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u.id, 'role', 'authenticated')::text, true);
    select coalesce(array_agg(k.key order by k.key), '{}') into esperadas
    from public.collections k
    where k.key in ('gb_players_v2', 'gb_comm_v2', 'gb_courses_v2', 'gb_epoch')
       or split_part(k.key, ':', 2) in (select c->>'id' from jsonb_array_elements(comm0) c
                                         where c->'members' ? u.id or c->>'admin' = u.id
                                            or coalesce(c->'admins', '[]'::jsonb) ? u.id)
       or (split_part(k.key, ':', 2) = 'libre' and public.mio_casual(k.value));
    begin
      perform set_config('role', 'authenticated', true);
      select coalesce(array_agg(key order by key), '{}') into vistas from public.collections;
      raise exception 'PRUEBA %', case when vistas = esperadas then 'ok' else 'FALLA' end;
    exception when others then
      if sqlerrm <> 'PRUEBA ok' then malos := malos + 1; end if;
    end;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  salida := salida || pg_temp.anotar(case when malos = 0 then 'PRUEBA ok' else 'PRUEBA FALLA' end,
    format('las %s cuentas leen exactamente lo mismo que antes%s',
           total, case when malos = 0 then '' else format(' (cambia para %s)', malos) end));

  if fila_comunidad is not null then
    begin
      perform set_config('role', 'authenticated', true);
      perform set_config('request.jwt.claims', jsonb_build_object('sub', socio, 'role', 'authenticated')::text, true);
      update public.collections set value = value where key = fila_comunidad;
      get diagnostics n = row_count;
      raise exception 'PRUEBA %', case when n = 1 then 'ok' else 'FALLA' end;
    exception when others then res := sqlerrm; end;
    salida := salida || pg_temp.anotar(res, 'los miembros siguen guardando las fechas de su comunidad');
  end if;

  salida := salida || '-- Funciones y tablas viejas' || E'\n';
  select count(*) into n
  from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
  salida := salida || pg_temp.anotar(case when n = 0 then 'PRUEBA ok' else 'PRUEBA FALLA' end,
                                     'ninguna función de la API se puede llamar sin cuenta');
  select count(*) into n
  from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.prokind = 'f' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
  salida := salida || pg_temp.anotar(case when n = 0 then 'PRUEBA ok' else 'PRUEBA FALLA' end,
                                     'ninguna función con poderes del dueño queda a la vista de la API');
  if to_regclass('public.profiles') is not null then
    begin
      perform set_config('role', 'authenticated', true);
      perform set_config('request.jwt.claims', jsonb_build_object('sub', afuera, 'role', 'authenticated')::text, true);
      execute 'select count(*) from public.profiles where id::text <> $1' into n using afuera;
      raise exception 'PRUEBA %', case when n = 0 then 'ok' else 'FALLA' end;
    exception when others then res := sqlerrm; end;
    salida := salida || pg_temp.anotar(res, 'en la tabla vieja de perfiles cada uno ve solo el suyo');
  end if;

  return salida;
end
$fn$;
