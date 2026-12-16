import { describe, expect, test } from 'vitest';
import {
    TOTAL_CASILLAS, contarCasillas, crearCasilla, crearTablero, duenoDe, reaccionar,
    valorDe, vecinasDe
} from '../src/juego/tablero.js';

const vacio = () => new Array(TOTAL_CASILLAS).fill(0);
const sumar = (tablero) => tablero.reduce((suma, casilla) => suma + valorDe(casilla), 0);

// Tablero con solo algunas casillas: { posicion: numero }
const tableroCon = (casillas) => Object.assign(vacio(), casillas);

describe('casillas', () => {
    test('guardan dueño y valor en un solo número', () => {
        expect(crearCasilla(2, 3)).toBe(23);
        expect(duenoDe(23)).toBe(2);
        expect(valorDe(23)).toBe(3);
    });

    test('con valor 0 no tienen dueño', () => {
        expect(crearCasilla(1, 0)).toBe(0);
    });
});

describe('crearTablero', () => {
    test('empieza con una casilla de cada jugador y es simétrico', () => {
        const tablero = crearTablero();
        expect(tablero).toHaveLength(64);
        expect(contarCasillas(tablero, 1)).toBe(1);
        expect(contarCasillas(tablero, 2)).toBe(1);
        expect(tablero[9]).toBe(13);
        expect(tablero[63 - 9]).toBe(23);
    });
});

describe('vecinasDe', () => {
    test.each([
        ['una del centro', 27, [19, 35, 26, 28]],
        ['la esquina superior izquierda', 0, [8, 1]],
        ['la esquina inferior derecha', 63, [55, 62]],
        ['el borde derecho, sin pasar a la otra fila', 15, [7, 23, 14]]
    ])('%s', (_, posicion, esperadas) => {
        expect(vecinasDe(posicion)).toEqual(esperadas);
    });
});

describe('reaccionar', () => {
    test('si no llega a 4 solo suma 1', () => {
        const { tablero, olas } = reaccionar(tableroCon({ 27: 12 }), 27, 1);
        expect(tablero).toEqual(tableroCon({ 27: 13 }));
        expect(olas).toHaveLength(1);
    });

    test('no modifica el tablero que recibe', () => {
        const original = tableroCon({ 27: 13 });
        reaccionar(original, 27, 1);
        expect(original).toEqual(tableroCon({ 27: 13 }));
    });

    test('con 4 explota, se vacía y contagia a sus vecinas', () => {
        const { tablero, olas } = reaccionar(tableroCon({ 27: 13 }), 27, 1);
        expect(tablero).toEqual(tableroCon({ 19: 11, 35: 11, 26: 11, 28: 11 }));
        expect(olas.map((ola) => ola.explotan)).toEqual([[], [27]]);
    });

    test('las casillas del rival cambian de dueño y conservan su número', () => {
        const { tablero } = reaccionar(tableroCon({ 27: 13, 28: 22 }), 27, 1);
        expect(tablero[28]).toBe(13);
    });

    test('encadena: es el ejemplo del README', () => {
        //  .  R2  .  .
        //  A1 A3  R3 .
        //  .  .   R1 .
        const antes = tableroCon({ 1: 22, 8: 11, 9: 13, 10: 23, 18: 21 });
        const { tablero, olas } = reaccionar(antes, 9, 1);

        expect(tablero).toEqual(tableroCon({
            1: 13, 2: 11, 8: 12, 9: 11, 11: 11, 17: 11, 18: 12
        }));
        expect(olas.map((ola) => ola.explotan)).toEqual([[], [9], [10]]);
    });

    test('dos que explotan a la vez se contagian entre ellas', () => {
        // 19 y 26 llegan a 4 en la misma ola; 18 es vecina de las dos
        const { tablero, olas } = reaccionar(tableroCon({ 27: 13, 19: 13, 26: 13 }), 27, 1);
        expect(olas[2].explotan).toEqual([19, 26]);
        expect(tablero[18]).toBe(12);
        expect(tablero[27]).toBe(12);
    });

    test('en los bordes se pierden unidades', () => {
        const { tablero } = reaccionar(tableroCon({ 0: 13 }), 0, 1);
        expect(tablero).toEqual(tableroCon({ 1: 11, 8: 11 }));
    });

    test('siempre termina, incluso con todo el tablero a punto de explotar', () => {
        const lleno = new Array(TOTAL_CASILLAS).fill(23);
        const { tablero } = reaccionar(lleno, 27, 1);
        expect(tablero.every((casilla) => valorDe(casilla) < 4)).toBe(true);
        expect(sumar(tablero)).toBeLessThan(sumar(lleno));
        expect(contarCasillas(tablero, 2)).toBe(0);
    });
});
