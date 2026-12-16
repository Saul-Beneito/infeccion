-- BASE DE DATOS DE INFECCIÓN
-- Se ejecuta entero, una sola vez, en Supabase > SQL Editor (proyecto vacío).


-- ============ TABLAS ============

create table public.perfiles (
    id     uuid primary key references auth.users (id) on delete cascade,
    nombre text not null unique check (char_length(nombre) between 2 and 24)
);

create table public.partidas (
    id           uuid primary key default gen_random_uuid(),
    jugador1     uuid not null,
    jugador2     uuid,
    estado       text not null default 'esperando'
                 check (estado in ('esperando', 'jugando', 'terminada')),
    creada_en    timestamptz not null default now(),
    visto_en     timestamptz not null default now(), -- última señal de quien espera
    empezada_en  timestamptz,
    terminada_en timestamptz,
    puntos1      int check (puntos1 >= 0),
    puntos2      int check (puntos2 >= 0),
    ganador      smallint check (ganador in (0, 1, 2)), -- 0 es empate

    -- La API usa estos nombres para pedir el nombre de cada jugador
    constraint fk_jugador1 foreign key (jugador1) references public.perfiles (id) on delete cascade,
    constraint fk_jugador2 foreign key (jugador2) references public.perfiles (id) on delete cascade,
    check (jugador1 <> jugador2)
);

-- Cada jugador solo puede tener una partida en espera
create unique index una_espera_por_jugador on public.partidas (jugador1)
    where estado = 'esperando';

-- LA PARTIDA SE GUARDA COMO UNA LISTA DE MOVIMIENTOS
-- Nunca se reescribe el tablero: cada jugada añade una fila pequeña.
-- Repitiendo los movimientos en orden se obtiene siempre el mismo tablero.
create table public.movimientos (
    partida_id uuid not null references public.partidas (id) on delete cascade,
    numero     int not null,       -- 1, 2, 3... el orden oficial
    jugador    smallint not null,  -- 1 o 2
    casilla    smallint not null check (casilla between 0 and 63),
    ms         int not null,       -- milisegundos desde que empezó la partida
    primary key (partida_id, numero)
);


-- ============ DISPARADORES ============

-- Al registrarse un usuario se crea su perfil. Si el nombre está cogido se le
-- añade un trozo de su id, para que el registro no falle.
create function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    elegido text := left(trim(coalesce(new.raw_user_meta_data ->> 'nombre', '')), 18);
begin
    if char_length(elegido) < 2 then
        elegido := 'Jugador';
    end if;

    if exists (select 1 from public.perfiles where nombre = elegido) then
        elegido := elegido || '-' || left(new.id::text, 5);
    end if;

    insert into public.perfiles (id, nombre) values (new.id, elegido);
    return new;
end $$;

create trigger al_registrarse after insert on auth.users
    for each row execute function public.crear_perfil();


-- Numera cada movimiento y le pone la hora del servidor. El "for update" hace
-- que, si los dos jugadores pulsan a la vez, uno espere al otro: así no hay dos
-- movimientos con el mismo número y todos ven el mismo orden.
create function public.numerar_movimiento() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    partida public.partidas;
begin
    select * into partida from public.partidas where id = new.partida_id for update;

    if partida.estado is distinct from 'jugando' then
        raise exception 'La partida no está en juego';
    end if;

    new.jugador := case auth.uid()
        when partida.jugador1 then 1
        when partida.jugador2 then 2
    end;

    if new.jugador is null then
        raise exception 'No juegas esta partida';
    end if;

    new.ms := floor(extract(epoch from clock_timestamp() - partida.empezada_en) * 1000);

    if new.ms < 0 or new.ms >= 120000 then
        raise exception 'Fuera de tiempo';
    end if;

    select coalesce(max(numero), 0) + 1 into new.numero
    from public.movimientos where partida_id = new.partida_id;

    return new;
end $$;

create trigger antes_de_mover before insert on public.movimientos
    for each row execute function public.numerar_movimiento();


-- Vigila los cambios de estado: esperando -> jugando -> terminada
create function public.controlar_partida() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
    yo           int := case when auth.uid() = old.jugador1 then 1 else 2 end;
    puntos_rival int := case when auth.uid() = old.jugador1 then new.puntos2 else new.puntos1 end;
begin
    if old.estado = 'terminada' then
        raise exception 'La partida ya ha terminado';
    end if;

    new.visto_en := now();

    if old.estado = 'esperando' then
        if new.estado <> 'esperando' or new.ganador is not null then
            raise exception 'La partida no ha empezado';
        end if;

        -- Alguien se une: empieza en 4 segundos
        if new.jugador2 is not null then
            if new.jugador2 is distinct from auth.uid() then
                raise exception 'Solo puedes unirte tú';
            end if;
            new.estado := 'jugando';
            new.empezada_en := now() + interval '4 seconds';
        end if;

        return new;
    end if;

    -- Está en juego: lo único que se puede hacer es terminarla
    if new.estado <> 'terminada' or new.jugador2 is distinct from old.jugador2
        or new.ganador is null or new.puntos1 is null or new.puntos2 is null then
        raise exception 'Cambio no permitido';
    end if;

    -- Antes de tiempo solo puedes ganar si el rival está eliminado (0 puntos).
    -- Rendirse, es decir, dar la victoria al rival, se puede siempre.
    if clock_timestamp() < old.empezada_en + interval '120 seconds'
        and new.ganador <> 3 - yo and puntos_rival > 0 then
        raise exception 'La partida todavía no ha terminado';
    end if;

    new.terminada_en := now();
    return new;
end $$;

create trigger antes_de_cambiar before update on public.partidas
    for each row execute function public.controlar_partida();


-- ============ TIEMPO REAL ============
-- La base de datos avisa por WebSocket (Broadcast) en dos tipos de canal privado:
--    partida:<id>  cada movimiento y cada cambio de estado de esa partida
--    sala          hay que volver a pedir la lista de partidas en espera

create function public.avisar_movimiento() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    perform realtime.send(
        jsonb_build_object('numero', new.numero, 'jugador', new.jugador,
                           'casilla', new.casilla, 'ms', new.ms),
        'movimiento', 'partida:' || new.partida_id, true);
    return null;
end $$;

create trigger al_mover after insert on public.movimientos
    for each row execute function public.avisar_movimiento();


create function public.avisar_partida() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
    if tg_op = 'UPDATE' then
        -- Las señales de vida de quien espera no interesan a nadie
        if new.estado = old.estado then
            return null;
        end if;
        perform realtime.send('{}'::jsonb, 'estado', 'partida:' || new.id, true);
    end if;

    perform realtime.send('{}'::jsonb, 'cambio', 'sala', true);
    return null;
end $$;

create trigger al_cambiar_partida after insert or update or delete on public.partidas
    for each row execute function public.avisar_partida();


-- ============ CONSULTAS ============

-- Hora del servidor, para que la cuenta atrás no dependa del reloj del ordenador
create function public.hora() returns timestamptz
language sql volatile set search_path = '' as 'select clock_timestamp()';

-- Partidas a la espera de contrincante. Se ocultan las abandonadas, es decir,
-- las que llevan 45 segundos sin señales de quien las creó.
create view public.sala with (security_invoker = true) as
    select partidas.id, partidas.jugador1, partidas.creada_en, perfiles.nombre
    from public.partidas
    join public.perfiles on perfiles.id = partidas.jugador1
    where partidas.estado = 'esperando'
      and partidas.visto_en > now() - interval '45 seconds';

-- Ranking: 3 puntos por victoria y 1 por empate
create view public.ranking with (security_invoker = true) as
    with resultados as (
        select jugador1 as jugador, ganador = 1 as gana, ganador = 0 as empata
        from public.partidas where estado = 'terminada'
        union all
        select jugador2, ganador = 2, ganador = 0
        from public.partidas where estado = 'terminada'
    )
    select perfiles.id, perfiles.nombre,
           count(*)::int as jugadas,
           (count(*) filter (where gana))::int as victorias,
           (count(*) filter (where gana) * 3 + count(*) filter (where empata))::int as puntos
    from resultados
    join public.perfiles on perfiles.id = resultados.jugador
    group by perfiles.id, perfiles.nombre;


-- ============ SEGURIDAD ============
-- Primero se quita todo y después se da solo lo necesario. Los permisos por
-- columna impiden, por ejemplo, que el cliente elija el número o la hora.

alter table public.perfiles enable row level security;
alter table public.partidas enable row level security;
alter table public.movimientos enable row level security;

revoke all on public.perfiles, public.partidas, public.movimientos,
              public.sala, public.ranking from anon, authenticated;
revoke execute on function public.crear_perfil(), public.numerar_movimiento(),
    public.controlar_partida(), public.avisar_movimiento(), public.avisar_partida(),
    public.hora() from public, anon, authenticated;

grant select on public.perfiles, public.partidas, public.movimientos,
                public.sala, public.ranking to authenticated;
grant insert (jugador1) on public.partidas to authenticated;
grant update (jugador2, visto_en, estado, puntos1, puntos2, ganador)
    on public.partidas to authenticated;
grant delete on public.partidas to authenticated;
grant insert (partida_id, casilla) on public.movimientos to authenticated;
grant execute on function public.hora() to authenticated;

create policy "ver perfiles" on public.perfiles
    for select to authenticated using (true);

create policy "ver partidas" on public.partidas
    for select to authenticated using (true);

create policy "crear la mía" on public.partidas
    for insert to authenticated with check (jugador1 = (select auth.uid()));

create policy "unirme o cambiar la mía" on public.partidas
    for update to authenticated
    using (estado = 'esperando' or (select auth.uid()) in (jugador1, jugador2))
    with check ((select auth.uid()) in (jugador1, jugador2));

create policy "cancelar la mía en espera" on public.partidas
    for delete to authenticated
    using (estado = 'esperando' and jugador1 = (select auth.uid()));

create policy "ver movimientos" on public.movimientos
    for select to authenticated using (true);

-- Quién puede mover lo comprueba numerar_movimiento()
create policy "mover" on public.movimientos
    for insert to authenticated with check (jugador in (1, 2));

-- Los usuarios pueden escuchar los canales, pero no enviar: solo la base de
-- datos emite avisos, así que nadie puede inventarse un movimiento.
create policy "escuchar canales" on realtime.messages
    for select to authenticated using (extension = 'broadcast');
