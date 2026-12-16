import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { elegirCasilla } from '../src/juego/bot.js';
import { DURACION } from '../src/juego/partida.js';
import { CUENTA_ATRAS, RITMO_ROBOT, crearPractica } from '../src/juego/practica.js';
import { TOTAL_CASILLAS, duenoDe } from '../src/juego/tablero.js';

const tableroCon = (casillas) => Object.assign(new Array(TOTAL_CASILLAS).fill(0), casillas);

describe('elegirCasilla', () => {
    test('elige la que más ventaja da', () => {
        // 27 explota y roba; 0 solo suma
        expect(elegirCasilla(tableroCon({ 0: 22, 27: 23, 28: 11 }), 2)).toBe(27);
    });

    test('si empatan prefiere la más cargada', () => {
        expect(elegirCasilla(tableroCon({ 0: 21, 27: 22 }), 2)).toBe(27);
    });

    test('si siguen empatando decide el azar', () => {
        const tablero = tableroCon({ 0: 21, 27: 21 });
        expect(elegirCasilla(tablero, 2, () => 0)).toBe(0);
        expect(elegirCasilla(tablero, 2, () => 0.99)).toBe(27);
    });

    test('devuelve null si no tiene casillas', () => {
        expect(elegirCasilla(tableroCon({}), 2)).toBeNull();
    });

    test('por defecto usa Math.random', () => {
        expect([0, 27]).toContain(elegirCasilla(tableroCon({ 0: 21, 27: 21 }), 2));
    });
});

describe('crearPractica', () => {
    let alCambiar;
    let alMover;
    let partida;

    beforeEach(() => {
        vi.useFakeTimers();
        alCambiar = vi.fn();
        alMover = vi.fn();
        partida = crearPractica({ alCambiar, alMover, azar: () => 0 });
        partida.iniciar();
    });

    afterEach(() => {
        partida.cerrar();
        vi.useRealTimers();
    });

    test('empieza con cuenta atrás y todavía no se puede mover', () => {
        expect(partida.ms()).toBe(-CUENTA_ATRAS);
        expect(partida.pulsar(9)).toBe('tiempo');
        expect(alMover).not.toHaveBeenCalled();
        expect(alCambiar).toHaveBeenCalledOnce();
    });

    test('juego con el jugador 1', () => {
        vi.advanceTimersByTime(CUENTA_ATRAS);
        expect(partida.miJugador()).toBe(1);
        expect(partida.enCamino()).toBe(0);
        expect(partida.pulsar(9)).toBeNull();
        expect(duenoDe(partida.leerEstado().tablero[10])).toBe(1);
    });

    test('el robot mueve solo', () => {
        vi.advanceTimersByTime(CUENTA_ATRAS + RITMO_ROBOT);
        expect(alMover.mock.calls[0][0]).toMatchObject({
            valido: true, movimiento: { jugador: 2, casilla: 54 }
        });
    });

    test('si no me muevo gana el robot y deja de jugar', () => {
        vi.advanceTimersByTime(CUENTA_ATRAS + DURACION);
        expect(partida.leerPartida()).toMatchObject({ estado: 'terminada', ganador: 2 });

        const movimientos = alMover.mock.calls.length;
        vi.advanceTimersByTime(10000);
        expect(alMover).toHaveBeenCalledTimes(movimientos);
    });

    test('termina en cuanto alguien es eliminado', () => {
        // Se juega siempre la mejor casilla y más rápido que el robot. El azar
        // es fijo para que la partida sea siempre la misma.
        vi.advanceTimersByTime(CUENTA_ATRAS);
        while (partida.leerPartida().estado === 'jugando') {
            vi.advanceTimersByTime(300);
            partida.pulsar(elegirCasilla(partida.leerEstado().tablero, 1, () => 0.6));
        }
        expect(partida.ms()).toBeLessThan(DURACION);
        expect(partida.leerPartida().ganador).toBe(1);
        expect(partida.leerEstado().eliminado).toBe(2);
    });

    test('rendirse da la victoria al robot', () => {
        partida.rendirse();
        expect(partida.leerPartida()).toMatchObject({ estado: 'terminada', ganador: 2, puntos1: 1 });
    });
});
