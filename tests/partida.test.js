import { describe, expect, test } from 'vitest';
import {
    COMBO_MAXIMO, DURACION, ENERGIA_MAXIMA, RECARGA, calcularEnergia, calcularPuntos,
    calcularResultado, crearEstado, haTerminado, motivoInvalido, mover, puntosDeCombo, rivalDe
} from '../src/juego/partida.js';
import { TOTAL_CASILLAS } from '../src/juego/tablero.js';

const MIA = 9;    // casilla inicial del jugador 1
const SUYA = 54;  // casilla inicial del jugador 2

// Estado con un tablero concreto: { posicion: numero }
const estadoCon = (casillas, cambios = {}) => ({
    ...crearEstado(),
    tablero: Object.assign(new Array(TOTAL_CASILLAS).fill(0), casillas),
    ...cambios
});

test('rivalDe', () => {
    expect(rivalDe(1)).toBe(2);
    expect(rivalDe(2)).toBe(1);
});

describe('energía', () => {
    const gastada = { ...crearEstado(), jugadores: { 1: { energia: 1, desde: 1000, combo: 0 } } };

    test('empieza llena y no pasa del máximo', () => {
        expect(calcularEnergia(crearEstado(), 1, 50000).energia).toBe(ENERGIA_MAXIMA);
    });

    test('se recupera con el tiempo y guarda lo que lleva de la siguiente', () => {
        expect(calcularEnergia(gastada, 1, 1000 + RECARGA * 2.5))
            .toEqual({ energia: 3, desde: 1000 + RECARGA * 2, progreso: 0.5 });
    });

    test('no se pierde si el reloj va un poco por detrás', () => {
        expect(calcularEnergia(gastada, 1, 900).energia).toBe(1);
    });

    test('al gastar no se pierde lo que se llevaba recargado', () => {
        const estado = estadoCon({ 27: 11 }, {
            jugadores: { 1: { energia: 1, desde: 0, combo: 0 }, 2: {} }
        });
        const { estado: despues } = mover(estado, { jugador: 1, casilla: 27, ms: RECARGA * 1.5 });
        expect(calcularEnergia(despues, 1, RECARGA * 2).energia).toBe(2);
    });
});

test.each([[0, 0], [4, 0], [5, 1], [6, 2], [7, 3], [40, COMBO_MAXIMO]])(
    'una cadena de %i explosiones da %i puntos',
    (explosiones, puntos) => expect(puntosDeCombo(explosiones)).toBe(puntos)
);

describe('motivoInvalido', () => {
    const mirar = (movimiento, enCamino) =>
        motivoInvalido(crearEstado(), { jugador: 1, casilla: MIA, ms: 0, ...movimiento }, enCamino);

    test('null si se puede mover', () => expect(mirar({})).toBeNull());

    test.each([
        ['antes de empezar', { ms: -1 }, 'tiempo'],
        ['cuando se ha acabado el tiempo', { ms: DURACION }, 'tiempo'],
        ['en una casilla negativa', { casilla: -1 }, 'fuera'],
        ['en una casilla que no existe', { casilla: 64 }, 'fuera'],
        ['en algo que no es una casilla', { casilla: null }, 'fuera'],
        ['en una casilla vacía', { casilla: 0 }, 'ajena'],
        ['en una casilla del rival', { casilla: SUYA }, 'ajena']
    ])('no se puede %s', (_, movimiento, motivo) => {
        expect(mirar(movimiento)).toBe(motivo);
    });

    test('no se puede con un jugador eliminado', () => {
        const estado = { ...crearEstado(), eliminado: 2 };
        expect(motivoInvalido(estado, { jugador: 1, casilla: MIA, ms: 0 })).toBe('tiempo');
    });

    test('cuenta la energía de los movimientos que están de camino', () => {
        expect(mirar({}, ENERGIA_MAXIMA - 1)).toBeNull();
        expect(mirar({}, ENERGIA_MAXIMA)).toBe('energia');
    });
});

describe('mover', () => {
    test('aplica la reacción y gasta energía', () => {
        const inicial = crearEstado();
        const jugada = mover(inicial, { jugador: 1, casilla: MIA, ms: 500 });

        expect(jugada).toMatchObject({ valido: true, explosiones: 1, combo: 0 });
        expect(jugada.estado.tablero[MIA]).toBe(0);
        expect(jugada.estado.tablero[MIA + 1]).toBe(11);
        expect(jugada.estado.jugadores[1].energia).toBe(ENERGIA_MAXIMA - 1);
        expect(jugada.estado.jugadores[2]).toEqual(inicial.jugadores[2]);
        expect(inicial).toEqual(crearEstado());
    });

    test('un movimiento no válido se ignora', () => {
        const inicial = crearEstado();
        const jugada = mover(inicial, { jugador: 1, casilla: SUYA, ms: 500 });
        expect(jugada.valido).toBe(false);
        expect(jugada.estado).toBe(inicial);
    });

    test('sin energía se ignora, aunque llegue del servidor', () => {
        let estado = estadoCon({ 0: 11, 2: 11, 4: 11, 6: 11, 16: 11, 18: 11, 63: 21 });
        [0, 2, 4, 6, 16].forEach((casilla) => {
            estado = mover(estado, { jugador: 1, casilla, ms: 100 }).estado;
        });
        expect(mover(estado, { jugador: 1, casilla: 18, ms: 100 }).valido).toBe(false);
        expect(mover(estado, { jugador: 1, casilla: 18, ms: 100 + RECARGA }).valido).toBe(true);
    });

    test('el tiempo nunca va hacia atrás', () => {
        const { estado } = mover(crearEstado(), { jugador: 1, casilla: MIA, ms: 500 });
        expect(mover(estado, { jugador: 2, casilla: SUYA, ms: 400 }).estado.ms).toBe(500);
    });

    test('acumula los puntos de combo', () => {
        const estado = estadoCon({ 24: 13, 25: 13, 26: 13, 27: 13, 28: 13, 63: 21 });
        const jugada = mover(estado, { jugador: 1, casilla: 24, ms: 0 });
        expect(jugada).toMatchObject({ explosiones: 5, combo: 1 });
        expect(jugada.estado.jugadores[1].combo).toBe(1);
    });

    test.each([[1, 2], [2, 1]])('si %i le quita todas las casillas, elimina a %i', (yo, rival) => {
        const estado = estadoCon({ 27: yo * 10 + 3, 28: rival * 10 + 1 });
        expect(mover(estado, { jugador: yo, casilla: 27, ms: 0 }).estado.eliminado).toBe(rival);
    });

    test('los mismos movimientos dan siempre el mismo resultado', () => {
        const movimientos = [
            { jugador: 1, casilla: 9, ms: 10 }, { jugador: 2, casilla: 54, ms: 20 },
            { jugador: 1, casilla: 10, ms: 1500 }, { jugador: 2, casilla: 9, ms: 1600 }
        ];
        const repetir = () => movimientos.reduce((e, m) => mover(e, m).estado, crearEstado());
        expect(repetir()).toEqual(repetir());
    });
});

describe('final', () => {
    test('termina por tiempo o por eliminación', () => {
        expect(haTerminado(crearEstado(), DURACION - 1)).toBe(false);
        expect(haTerminado(crearEstado(), DURACION)).toBe(true);
        expect(haTerminado({ ...crearEstado(), eliminado: 1 }, 0)).toBe(true);
    });

    test('los puntos son casillas más combos', () => {
        const estado = estadoCon({ 0: 11, 1: 13, 63: 22 });
        estado.jugadores[1].combo = 4;
        expect(calcularPuntos(estado, 1)).toBe(6);
        expect(calcularResultado(estado)).toEqual({ puntos1: 6, puntos2: 1, ganador: 1 });
    });

    test('puede ganar el jugador 2 o haber empate', () => {
        expect(calcularResultado(estadoCon({ 0: 11, 62: 21, 63: 21 })).ganador).toBe(2);
        expect(calcularResultado(crearEstado()).ganador).toBe(0);
    });

    test('el eliminado se queda a 0 aunque tuviera combos', () => {
        const estado = estadoCon({ 0: 11 }, { eliminado: 2 });
        estado.jugadores[2].combo = 30;
        expect(calcularResultado(estado)).toEqual({ puntos1: 1, puntos2: 0, ganador: 1 });
    });
});
