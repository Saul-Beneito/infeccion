import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { crearApi } from '../src/servidor/api.js';

const URL = 'https://prueba.supabase.co';
const HORA = 1_000_000;

// Respuesta de mentira de fetch
const responder = (datos, estado = 200) => ({
    ok: estado < 400,
    status: estado,
    text: async () => (datos === undefined ? '' : JSON.stringify(datos))
});

const datosDeSesion = (token = 'token1') => ({
    access_token: token,
    refresh_token: `renovar-${token}`,
    expires_in: 3600,
    user: { id: 'ana', user_metadata: { nombre: 'Ana' } }
});

let pedir;
let almacen;
let ahora;
let api;

beforeEach(() => {
    const guardado = new Map();
    almacen = {
        getItem: (clave) => guardado.get(clave) ?? null,
        setItem: (clave, valor) => guardado.set(clave, valor),
        removeItem: (clave) => guardado.delete(clave)
    };
    ahora = HORA;
    pedir = vi.fn();
    api = crearApi({ url: URL, clave: 'publica', pedir, almacen, reloj: () => ahora });
});

// Inicia sesión y olvida esa petición
async function iniciarSesion() {
    pedir.mockResolvedValueOnce(responder(datosDeSesion()));
    await api.entrar('ana@a.es', 'secreta');
    pedir.mockClear();
}

// Resumen de la petición número n: método, ruta y cuerpo
function peticion(n = 0) {
    const [ruta, { method, body, headers }] = pedir.mock.calls[n];
    return { metodo: method, ruta: ruta.replace(URL, ''), cuerpo: body && JSON.parse(body), headers };
}

describe('sesión', () => {
    test('entrar guarda la sesión', async () => {
        pedir.mockResolvedValue(responder(datosDeSesion()));
        await api.entrar('ana@a.es', 'secreta');

        expect(peticion()).toMatchObject({
            metodo: 'POST',
            ruta: '/auth/v1/token?grant_type=password',
            cuerpo: { email: 'ana@a.es', password: 'secreta' }
        });
        expect(peticion().headers).toEqual({ apikey: 'publica', 'Content-Type': 'application/json' });
        expect(api.leerSesion()).toEqual({
            token: 'token1', renovacion: 'renovar-token1', caduca: HORA + 3600000,
            id: 'ana', nombre: 'Ana'
        });
    });

    test('registrar envía el nombre y entra directamente', async () => {
        pedir.mockResolvedValue(responder(datosDeSesion()));
        expect(await api.registrar('Ana', 'ana@a.es', 'secreta')).toMatchObject({ id: 'ana' });
        expect(peticion()).toMatchObject({
            ruta: '/auth/v1/signup',
            cuerpo: { email: 'ana@a.es', password: 'secreta', data: { nombre: 'Ana' } }
        });
    });

    test('registrar devuelve null si hay que confirmar el email', async () => {
        pedir.mockResolvedValue(responder({ id: 'ana' }));
        expect(await api.registrar('Ana', 'ana@a.es', 'secreta')).toBeNull();
        expect(api.leerSesion()).toBeNull();
    });

    test('salir borra la sesión aunque falle el servidor', async () => {
        await iniciarSesion();
        pedir.mockRejectedValue(new TypeError('sin red'));
        await api.salir();
        expect(peticion().headers.Authorization).toBe('Bearer token1');
        expect(api.leerSesion()).toBeNull();
    });

    test('sin sesión no se pide nada', async () => {
        await expect(api.pedirSala()).rejects.toMatchObject({ codigo: 'sin_sesion' });
        expect(pedir).not.toHaveBeenCalled();
    });
});

describe('renovar la sesión', () => {
    beforeEach(async () => {
        await iniciarSesion();
        ahora += 3600000;
    });

    test('si ha caducado se renueva una sola vez para varias peticiones', async () => {
        pedir.mockImplementation(async (ruta) =>
            responder(ruta.includes('refresh_token') ? datosDeSesion('token2') : []));

        await Promise.all([api.pedirSala(), api.pedirRanking()]);

        const rutas = pedir.mock.calls.map(([ruta]) => ruta);
        expect(rutas.filter((ruta) => ruta.includes('refresh_token'))).toHaveLength(1);
        expect(peticion(0).cuerpo).toEqual({ refresh_token: 'renovar-token1' });
        expect(peticion(1).headers.Authorization).toBe('Bearer token2');
    });

    test('si el servidor la rechaza hay que volver a entrar', async () => {
        pedir.mockResolvedValue(responder({ error_code: 'refresh_token_not_found' }, 400));
        await expect(api.pedirSala()).rejects.toMatchObject({ codigo: 'sin_sesion' });
        expect(api.leerSesion()).toBeNull();
    });

    test.each([
        ['no hay internet', () => Promise.reject(new TypeError('sin red'))],
        ['el servidor está caído', async () => responder(undefined, 503)]
    ])('si %s se conserva', async (_, respuesta) => {
        pedir.mockImplementation(respuesta);
        await expect(api.obtenerToken()).rejects.toThrow();
        expect(api.leerSesion()).not.toBeNull();
    });
});

describe('errores', () => {
    test.each([
        ['los conocidos se traducen', { error_code: 'invalid_credentials', msg: 'Invalid' },
            'Email o contraseña incorrectos.'],
        ['si no, se usa el mensaje de Auth', { error_code: 'otro', msg: 'De Auth' }, 'De Auth'],
        ['o el de la base de datos', { code: 'P0001', message: 'Fuera de tiempo' }, 'Fuera de tiempo'],
        ['o uno general', undefined, 'Error 400 del servidor.']
    ])('%s', async (_, datos, mensaje) => {
        pedir.mockResolvedValue(responder(datos, 400));
        await expect(api.entrar('a', 'b')).rejects.toMatchObject({
            name: 'ErrorServidor', message: mensaje, estado: 400
        });
    });

    test('sin conexión', async () => {
        pedir.mockRejectedValue(new TypeError('sin red'));
        await expect(api.entrar('a', 'b')).rejects.toMatchObject({ codigo: 'sin_conexion' });
    });
});

describe('partidas', () => {
    beforeEach(iniciarSesion);

    test('crear cancela antes la que estuviera en espera', async () => {
        pedir.mockResolvedValueOnce(responder()).mockResolvedValueOnce(responder([{ id: 'p1' }], 201));
        expect(await api.crearPartida()).toEqual({ id: 'p1' });
        expect(peticion(0)).toMatchObject({
            metodo: 'DELETE', ruta: '/rest/v1/partidas?jugador1=eq.ana&estado=eq.esperando'
        });
        expect(peticion(1)).toMatchObject({
            metodo: 'POST', ruta: '/rest/v1/partidas', cuerpo: { jugador1: 'ana' }
        });
        expect(peticion(1).headers.Prefer).toBe('return=representation');
    });

    test('unirse solo funciona si sigue en espera', async () => {
        pedir.mockResolvedValueOnce(responder([{ id: 'p1' }]));
        expect(await api.unirse('p1')).toEqual({ id: 'p1' });
        expect(peticion()).toMatchObject({
            metodo: 'PATCH',
            ruta: '/rest/v1/partidas?id=eq.p1&estado=eq.esperando',
            cuerpo: { jugador2: 'ana' }
        });

        pedir.mockResolvedValueOnce(responder([]));
        await expect(api.unirse('p1')).rejects.toMatchObject({ codigo: 'ocupada' });
    });

    test('pedirPartida falla si no existe', async () => {
        pedir.mockResolvedValueOnce(responder([{ id: 'p1' }])).mockResolvedValueOnce(responder([]));
        expect(await api.pedirPartida('p1')).toEqual({ id: 'p1' });
        await expect(api.pedirPartida('p2')).rejects.toMatchObject({ codigo: 'no_existe' });
    });

    test.each([
        ['cancelarPartida', [], 'DELETE', 'esperando', undefined],
        ['seguirEsperando', [], 'PATCH', 'esperando', { visto_en: new Date(HORA).toISOString() }],
        ['terminarPartida', [{ puntos1: 5, puntos2: 3, ganador: 1 }], 'PATCH', 'jugando',
            { estado: 'terminada', puntos1: 5, puntos2: 3, ganador: 1 }]
    ])('%s', async (funcion, datos, metodo, estado, cuerpo) => {
        pedir.mockResolvedValue(responder());
        await api[funcion]('p1', ...datos);
        expect(peticion()).toMatchObject({
            metodo, ruta: `/rest/v1/partidas?id=eq.p1&estado=eq.${estado}`
        });
        expect(peticion().cuerpo).toEqual(cuerpo);
    });

    test('mover devuelve el movimiento numerado por el servidor', async () => {
        pedir.mockResolvedValue(responder([{ numero: 7 }], 201));
        expect(await api.mover('p1', 27)).toEqual({ numero: 7 });
        expect(peticion()).toMatchObject({
            metodo: 'POST', ruta: '/rest/v1/movimientos', cuerpo: { partida_id: 'p1', casilla: 27 }
        });
    });

    test('pedirMovimientos pide solo los que faltan', async () => {
        pedir.mockResolvedValue(responder([]));
        await api.pedirMovimientos('p1', 12);
        expect(peticion()).toMatchObject({
            metodo: 'GET', ruta: '/rest/v1/movimientos?partida_id=eq.p1&numero=gt.12&order=numero'
        });
    });

    test('medirDesfase descuenta lo que tarda la respuesta', async () => {
        pedir.mockImplementation(async () => {
            ahora += 200;
            return responder(new Date(HORA + 5100).toISOString());
        });
        expect(await api.medirDesfase()).toBe(5000);
    });
});

describe('valores por defecto', () => {
    afterEach(() => vi.unstubAllGlobals());

    test('usa el fetch, el almacén y el reloj del navegador', async () => {
        const buscar = vi.fn().mockResolvedValue(responder(datosDeSesion()));
        vi.stubGlobal('fetch', buscar);
        vi.stubGlobal('localStorage', almacen);

        await crearApi({ url: URL, clave: 'publica' }).entrar('ana@a.es', 'secreta');

        expect(buscar).toHaveBeenCalledOnce();
        expect(JSON.parse(almacen.getItem('infeccion.sesion')).caduca).toBeGreaterThan(Date.now());
    });
});
