import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { DURACION, ENERGIA_MAXIMA } from '../src/juego/partida.js';
import {
    MARGEN_FINAL, REPASO, SENAL_ESPERA, crearPartidaOnline
} from '../src/servidor/partidaOnline.js';

// Servidor de mentira: guarda una partida y sus movimientos como la base de
// datos, y deja enviar avisos como si llegaran por el WebSocket
function crearServidor() {
    const servidor = {
        partida: {
            id: 'p1', jugador1: 'ana', jugador2: 'luis', estado: 'jugando',
            empezada_en: new Date(Date.now()).toISOString()
        },
        movimientos: [],
        canal: null,
        salir: vi.fn()
    };

    servidor.anadir = (jugador, casilla, ms = Date.now() - Date.parse(servidor.partida.empezada_en)) => {
        const movimiento = { numero: servidor.movimientos.length + 1, jugador, casilla, ms };
        servidor.movimientos.push(movimiento);
        return movimiento;
    };

    servidor.realtime = {
        suscribir: vi.fn((tema, canal) => {
            servidor.canal = canal;
            return servidor.salir;
        })
    };

    servidor.crearApi = (yo) => ({
        leerSesion: () => (yo ? { id: yo } : null),
        medirDesfase: vi.fn(async () => 0),
        pedirPartida: vi.fn(async () => ({ ...servidor.partida })),
        pedirMovimientos: vi.fn(async (id, desde) =>
            servidor.movimientos.filter(({ numero }) => numero > desde)),
        mover: vi.fn(async (id, casilla) =>
            servidor.anadir(yo === servidor.partida.jugador1 ? 1 : 2, casilla)),
        terminarPartida: vi.fn(async (id, resultado) => {
            Object.assign(servidor.partida, { estado: 'terminada' }, resultado);
        }),
        seguirEsperando: vi.fn(async () => null),
        cancelarPartida: vi.fn(async () => null)
    });

    return servidor;
}

let servidor;
let api;
let avisos;
let partida;

async function abrir(yo = 'ana') {
    api = servidor.crearApi(yo);
    avisos = { alCambiar: vi.fn(), alMover: vi.fn(), alFallar: vi.fn() };
    partida = crearPartidaOnline({ api, realtime: servidor.realtime, id: 'p1', ...avisos });
    await partida.iniciar();
}

const avanzar = (ms) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
    vi.useFakeTimers();
    servidor = crearServidor();
});

afterEach(() => {
    partida.cerrar();
    vi.useRealTimers();
});

describe('al entrar', () => {
    test.each([['ana', 1], ['luis', 2], ['eva', 0], [null, 0]])(
        '%s es el jugador %i',
        async (yo, numero) => {
            await abrir(yo);
            expect(partida.miJugador()).toBe(numero);
        }
    );

    test('reconstruye el tablero con los movimientos ya jugados', async () => {
        servidor.anadir(1, 9, 0);
        servidor.anadir(2, 54, 0);
        await abrir();
        expect(partida.leerEstado().tablero[10]).toBe(11);
        expect(partida.leerEstado().tablero[53]).toBe(21);
        expect(partida.leerPartida().id).toBe('p1');
        expect(avisos.alCambiar).toHaveBeenCalled();
        expect(servidor.realtime.suscribir.mock.calls[0][0]).toBe('partida:p1');
    });

    test('usa la hora del servidor', async () => {
        api = servidor.crearApi('ana');
        api.medirDesfase = async () => -3000;
        partida = crearPartidaOnline({
            api, realtime: servidor.realtime, id: 'p1', alCambiar() {}, alMover() {}, alFallar() {}
        });
        expect(partida.ms()).toBe(-Infinity);
        await partida.iniciar();
        expect(partida.ms()).toBe(-3000);
    });

    test('si se cierra mientras carga no se queda escuchando', async () => {
        const abriendo = abrir();
        partida.cerrar();
        await abriendo;
        expect(servidor.realtime.suscribir).not.toHaveBeenCalled();
        expect(avisos.alCambiar).not.toHaveBeenCalled();
    });
});

describe('mover', () => {
    test('envía la casilla y aplica la respuesta', async () => {
        await abrir();
        const pulsacion = partida.pulsar(9);
        expect(partida.enCamino()).toBe(1);
        expect(await pulsacion).toBeNull();
        expect(partida.enCamino()).toBe(0);
        expect(api.mover).toHaveBeenCalledWith('p1', 9);
        expect(avisos.alMover.mock.calls[0][0]).toMatchObject({
            valido: true, movimiento: { numero: 1, jugador: 1, casilla: 9 }
        });
    });

    test('si llega también por el WebSocket no se aplica dos veces', async () => {
        await abrir();
        await partida.pulsar(9);
        servidor.canal.alRecibir('movimiento', servidor.movimientos[0]);
        expect(avisos.alMover).toHaveBeenCalledOnce();
    });

    test('aplica los movimientos del rival', async () => {
        await abrir();
        servidor.canal.alRecibir('movimiento', servidor.anadir(2, 54));
        expect(partida.leerEstado().tablero[53]).toBe(21);
    });

    test('no envía los movimientos que no son válidos', async () => {
        await abrir();
        expect(await partida.pulsar(54)).toBe('ajena');
        expect(api.mover).not.toHaveBeenCalled();
    });

    test('no deja gastar más energía de la que hay mientras el servidor contesta', async () => {
        await abrir();
        api.mover.mockReturnValue(new Promise(() => {}));
        for (let i = 0; i < ENERGIA_MAXIMA; i++) partida.pulsar(9);
        expect(await partida.pulsar(9)).toBe('energia');
        expect(api.mover).toHaveBeenCalledTimes(ENERGIA_MAXIMA);
    });

    test('quien mira no puede mover, ni se puede antes de que llegue el rival', async () => {
        await abrir('eva');
        expect(await partida.pulsar(9)).toBe('tiempo');
        partida.cerrar();

        servidor.partida.estado = 'esperando';
        await abrir('ana');
        expect(await partida.pulsar(9)).toBe('tiempo');
    });

    test('avisa si el servidor lo rechaza', async () => {
        await abrir();
        const error = new Error('Fuera de tiempo');
        api.mover.mockRejectedValue(error);
        await partida.pulsar(9);
        expect(avisos.alFallar).toHaveBeenCalledWith(error);
        expect(partida.enCamino()).toBe(0);
    });
});

describe('esperar rival', () => {
    beforeEach(async () => {
        Object.assign(servidor.partida, { estado: 'esperando', jugador2: null, empezada_en: null });
        await abrir();
    });

    test('envía señales de vida, aunque alguna falle', async () => {
        api.seguirEsperando.mockRejectedValueOnce(new Error('sin red'));
        await avanzar(SENAL_ESPERA * 2);
        expect(api.seguirEsperando).toHaveBeenCalledTimes(2);
    });

    test('se entera de que ha llegado el rival', async () => {
        Object.assign(servidor.partida, {
            estado: 'jugando', jugador2: 'luis', empezada_en: new Date().toISOString()
        });
        servidor.canal.alRecibir('estado', {});
        await avanzar(0);
        expect(partida.leerPartida().estado).toBe('jugando');
    });

    test('al irse cancela la partida', () => {
        api.cancelarPartida.mockRejectedValue(new Error('sin red'));
        partida.cerrar();
        expect(api.cancelarPartida).toHaveBeenCalledWith('p1');
        expect(servidor.salir).toHaveBeenCalled();
    });
});

describe('avisos perdidos', () => {
    test('repasa de vez en cuando, aunque algún repaso falle', async () => {
        await abrir();
        servidor.anadir(2, 54);
        api.pedirPartida.mockRejectedValueOnce(new Error('sin red'));
        await avanzar(REPASO);
        expect(partida.leerEstado().tablero[53]).toBe(0);
        await avanzar(REPASO);
        expect(partida.leerEstado().tablero[53]).toBe(21);
    });

    test('se pone al día al reconectar', async () => {
        await abrir();
        servidor.anadir(2, 54);
        servidor.canal.alUnirse();
        await avanzar(0);
        expect(partida.leerEstado().tablero[53]).toBe(21);
    });

    test('deja de repasar cuando ha terminado', async () => {
        servidor.partida.estado = 'terminada';
        await abrir();
        await avanzar(REPASO * 3);
        expect(api.pedirPartida).toHaveBeenCalledOnce();
    });
});

describe('final', () => {
    // Deja al jugador 2 sin casillas: el 1 explota junto a la única que tiene
    function eliminarAlRival() {
        let ms = 0;
        const jugar = (casilla) => servidor.anadir(1, casilla, ms += 1300);
        jugar(9);
        // Avanza en diagonal hacia 54 cargando cada casilla hasta que explota
        let mia = 10;
        for (const siguiente of [18, 19, 27, 28, 36, 37, 45, 46, null]) {
            jugar(mia); jugar(mia); jugar(mia);
            mia = siguiente;
        }
    }

    test('al acabar el tiempo guarda el resultado', async () => {
        await abrir();
        await partida.pulsar(9);
        await avanzar(DURACION);
        expect(api.terminarPartida).not.toHaveBeenCalled();
        await avanzar(MARGEN_FINAL + 1000);
        expect(api.terminarPartida).toHaveBeenCalledExactlyOnceWith('p1', {
            puntos1: 4, puntos2: 1, ganador: 1
        });
        expect(partida.leerPartida().estado).toBe('terminada');
    });

    test('si falla al guardar lo vuelve a intentar', async () => {
        await abrir();
        api.terminarPartida.mockRejectedValueOnce(new Error('sin red'));
        await avanzar(DURACION + MARGEN_FINAL + 3000);
        expect(avisos.alFallar).toHaveBeenCalledOnce();
        expect(partida.leerPartida().estado).toBe('terminada');
    });

    test('si elimina al rival termina en el acto', async () => {
        eliminarAlRival();
        await abrir();
        await avanzar(0);
        expect(partida.leerEstado().eliminado).toBe(2);
        expect(api.terminarPartida).toHaveBeenCalledOnce();
        expect(servidor.partida).toMatchObject({ estado: 'terminada', puntos2: 0, ganador: 1 });
    });

    test('quien solo mira no guarda nada', async () => {
        await abrir('eva');
        await avanzar(DURACION + MARGEN_FINAL + 1000);
        expect(api.terminarPartida).not.toHaveBeenCalled();
    });

    test('rendirse da la victoria al rival', async () => {
        await abrir('luis');
        await partida.rendirse();
        expect(servidor.partida).toMatchObject({ estado: 'terminada', ganador: 1 });
    });
});
