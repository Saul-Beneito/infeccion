// Ejecuta supabase/esquema.sql en un Postgres de verdad, en memoria (PGlite),
// y comprueba los permisos y los disparadores desde el punto de vista del usuario.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, test } from 'vitest';

const ANA = '11111111-1111-1111-1111-111111111111';
const LUIS = '22222222-2222-2222-2222-222222222222';
const EVA = '33333333-3333-3333-3333-333333333333';

// Lo que Supabase ya trae hecho. realtime.send() guarda los avisos en una tabla.
const SUPABASE = `
    create role anon;
    create role authenticated;
    create schema auth;
    create schema realtime;
    grant usage on schema auth, public to anon, authenticated;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('prueba.usuario', true), '')::uuid $$;
    create table realtime.messages (extension text, payload jsonb, event text, topic text, private boolean);
    alter table realtime.messages enable row level security;
    create function realtime.send(payload jsonb, event text, topic text, private boolean)
        returns void language sql as
        $$ insert into realtime.messages values ('broadcast', payload, event, topic, private) $$;
`;

let db;

// Ejecuta una consulta como ese usuario, igual que lo hace la API
async function como(usuario, consulta, datos = []) {
    await db.query(`select set_config('prueba.usuario', $1, false)`, [usuario]);
    await db.exec('set role authenticated');
    try {
        return (await db.query(consulta, datos)).rows;
    } finally {
        await db.exec('reset role');
    }
}

const crear = async (usuario) =>
    (await como(usuario, 'insert into partidas (jugador1) values ($1) returning *', [usuario]))[0];
const unirse = (usuario, id) =>
    como(usuario, `update partidas set jugador2 = $1 where id = $2 and estado = 'esperando' returning *`,
        [usuario, id]);
const mover = (usuario, id, casilla) =>
    como(usuario, 'insert into movimientos (partida_id, casilla) values ($1, $2) returning *',
        [id, casilla]);
const terminar = (usuario, id, puntos1, puntos2, ganador) =>
    como(usuario, `update partidas set estado = 'terminada', puntos1 = $2, puntos2 = $3, ganador = $4
                   where id = $1 and estado = 'jugando' returning *`, [id, puntos1, puntos2, ganador]);

// Hace como si la partida hubiera empezado hace unos segundos
async function empezadaHace(id, segundos) {
    await db.exec('alter table partidas disable trigger user');
    await db.query(`update partidas set empezada_en = now() - make_interval(secs => $2) where id = $1`,
        [id, segundos]);
    await db.exec('alter table partidas enable trigger user');
}

async function partidaEnJuego(segundos = 10) {
    const { id } = await crear(ANA);
    await unirse(LUIS, id);
    await empezadaHace(id, segundos);
    return id;
}

beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE);
    await db.exec(readFileSync('supabase/esquema.sql', 'utf8'));
    await db.query(`insert into auth.users values ($1, '{"nombre":"Ana"}'), ($2, '{"nombre":"Luis"}'),
        ($3, '{"nombre":"Ana"}')`, [ANA, LUIS, EVA]);
}, 60000);

beforeEach(() => db.exec('truncate partidas, movimientos, realtime.messages'));

test('al registrarse se crea un perfil con un nombre que no se repite', async () => {
    const perfiles = await como(ANA, 'select nombre from perfiles order by id');
    expect(perfiles.map(({ nombre }) => nombre)).toEqual(['Ana', 'Luis', 'Ana-33333']);
});

describe('sala', () => {
    test('se ven las partidas en espera y desaparecen al llenarse', async () => {
        const { id } = await crear(ANA);
        expect(await como(LUIS, 'select id, nombre from sala')).toEqual([{ id, nombre: 'Ana' }]);
        const [partida] = await unirse(LUIS, id);
        expect(partida.estado).toBe('jugando');
        expect(partida.empezada_en.getTime()).toBeGreaterThan(Date.now());
        expect(await como(LUIS, 'select * from sala')).toEqual([]);
    });

    test('solo entra el primero', async () => {
        const { id } = await crear(ANA);
        expect(await unirse(LUIS, id)).toHaveLength(1);
        expect(await unirse(EVA, id)).toHaveLength(0);
    });

    test('no se puede crear, meter ni cancelar en nombre de otro', async () => {
        await expect(como(LUIS, 'insert into partidas (jugador1) values ($1)', [ANA]))
            .rejects.toThrow(/row-level security/);
        const { id } = await crear(ANA);
        await expect(como(ANA, 'update partidas set jugador2 = $1 where id = $2', [LUIS, id]))
            .rejects.toThrow('Solo puedes unirte tú');
        expect(await como(LUIS, 'delete from partidas where id = $1 returning id', [id])).toEqual([]);
        expect(await como(ANA, 'delete from partidas where id = $1 returning id', [id])).toHaveLength(1);
    });

    test('nadie puede jugar contra sí mismo ni esperar en dos partidas', async () => {
        const { id } = await crear(ANA);
        await expect(unirse(ANA, id)).rejects.toThrow(/check constraint/);
        await expect(crear(ANA)).rejects.toThrow(/una_espera_por_jugador/);
    });
});

describe('movimientos', () => {
    test('el servidor pone el número, el jugador y el tiempo', async () => {
        const id = await partidaEnJuego(10);
        const [primero] = await mover(ANA, id, 9);
        const [segundo] = await mover(LUIS, id, 54);
        expect(primero).toMatchObject({ numero: 1, jugador: 1, casilla: 9 });
        expect(segundo).toMatchObject({ numero: 2, jugador: 2, casilla: 54 });
        expect(primero.ms).toBeGreaterThanOrEqual(10000);
        expect(primero.ms).toBeLessThan(13000);
    });

    test('no se pueden falsear ni modificar', async () => {
        const id = await partidaEnJuego();
        await mover(ANA, id, 9);
        await expect(como(LUIS, 'insert into movimientos (partida_id, casilla, jugador) values ($1, 9, 1)', [id]))
            .rejects.toThrow(/permission denied/);
        await expect(como(LUIS, 'delete from movimientos')).rejects.toThrow(/permission denied/);
        await expect(como(LUIS, 'update movimientos set casilla = 1')).rejects.toThrow(/permission denied/);
    });

    test.each([
        ['quien no juega', EVA, 10, 'No juegas esta partida'],
        ['antes de empezar', ANA, -3, 'Fuera de tiempo'],
        ['al acabar el tiempo', ANA, 121, 'Fuera de tiempo']
    ])('no puede mover: %s', async (_, usuario, segundos, mensaje) => {
        const id = await partidaEnJuego(segundos);
        await expect(mover(usuario, id, 9)).rejects.toThrow(mensaje);
    });

    test('no se puede mover mientras se espera rival', async () => {
        const { id } = await crear(ANA);
        await expect(mover(ANA, id, 9)).rejects.toThrow('La partida no está en juego');
    });
});

describe('final', () => {
    test('al acabar el tiempo se guarda una sola vez', async () => {
        const id = await partidaEnJuego(121);
        expect(await terminar(ANA, id, 30, 20, 1)).toHaveLength(1);
        expect(await terminar(LUIS, id, 0, 99, 2)).toHaveLength(0);
    });

    test('antes de tiempo solo se puede ganar eliminando al rival', async () => {
        const id = await partidaEnJuego(10);
        await expect(terminar(ANA, id, 30, 20, 1)).rejects.toThrow('todavía no ha terminado');
        expect(await terminar(ANA, id, 30, 0, 1)).toHaveLength(1);
    });

    test('rendirse se puede siempre', async () => {
        const id = await partidaEnJuego(10);
        expect(await terminar(ANA, id, 30, 20, 2)).toHaveLength(1);
    });

    test('quien no juega no puede terminarla', async () => {
        const id = await partidaEnJuego(121);
        await expect(terminar(EVA, id, 1, 2, 2)).resolves.toEqual([]);
    });

    test('el ranking da 3 puntos por ganar y 1 por empatar', async () => {
        await terminar(ANA, await partidaEnJuego(121), 30, 20, 1);
        await terminar(ANA, await partidaEnJuego(121), 20, 20, 0);
        const ranking = await como(ANA, 'select * from ranking order by puntos desc');
        expect(ranking).toEqual([
            { id: ANA, nombre: 'Ana', jugadas: 2, victorias: 1, puntos: 4 },
            { id: LUIS, nombre: 'Luis', jugadas: 2, victorias: 0, puntos: 1 }
        ]);
    });
});

test('avisa por Realtime de lo que interesa, y nada más', async () => {
    const { id } = await crear(ANA);
    await como(ANA, 'update partidas set visto_en = now() where id = $1', [id]);
    await unirse(LUIS, id);
    await empezadaHace(id, 10);
    await mover(ANA, id, 9);

    const { rows } = await db.query('select event, topic, payload, private from realtime.messages');
    expect(rows.map(({ event, topic }) => [event, topic])).toEqual([
        ['cambio', 'sala'],
        ['estado', `partida:${id}`],
        ['cambio', 'sala'],
        ['movimiento', `partida:${id}`]
    ]);
    expect(rows.every((aviso) => aviso.private)).toBe(true);
    expect(rows[3].payload).toMatchObject({ numero: 1, jugador: 1, casilla: 9 });
});

test('un visitante sin cuenta no puede leer nada', async () => {
    await db.exec('set role anon');
    await expect(db.query('select * from partidas')).rejects.toThrow(/permission denied/);
    await db.exec('reset role');
});
