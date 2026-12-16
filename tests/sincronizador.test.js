import { beforeEach, expect, test, vi } from 'vitest';
import { crearSincronizador } from '../src/servidor/sincronizador.js';

const movimiento = (numero) => ({ numero });

let aplicados;
let pedirDesde;
let sincronizador;

beforeEach(() => {
    aplicados = [];
    pedirDesde = vi.fn().mockResolvedValue([]);
    sincronizador = crearSincronizador({
        pedirDesde, aplicar: ({ numero }) => aplicados.push(numero)
    });
});

test('aplica los movimientos en orden sin preguntar al servidor', () => {
    [1, 2, 3].map(movimiento).forEach(sincronizador.recibir);
    expect(aplicados).toEqual([1, 2, 3]);
    expect(pedirDesde).not.toHaveBeenCalled();
});

test('ignora los repetidos', () => {
    [1, 1, 2, 1, 2].map(movimiento).forEach(sincronizador.recibir);
    expect(aplicados).toEqual([1, 2]);
});

test('ordena los que llegan desordenados', () => {
    [2, 3, 1].map(movimiento).forEach(sincronizador.recibir);
    expect(aplicados).toEqual([1, 2, 3]);
});

test('si se pierde uno lo pide una sola vez', async () => {
    pedirDesde.mockResolvedValue([2, 3, 4].map(movimiento));
    [1, 3, 4].map(movimiento).forEach(sincronizador.recibir);
    expect(aplicados).toEqual([1]);

    await vi.waitFor(() => expect(aplicados).toEqual([1, 2, 3, 4]));
    expect(pedirDesde).toHaveBeenCalledExactlyOnceWith(1);
});

test('si falla la petición sigue funcionando después', async () => {
    pedirDesde.mockRejectedValueOnce(new Error('sin red'));
    sincronizador.recibir(movimiento(2));
    await vi.waitFor(() => expect(pedirDesde).toHaveBeenCalledOnce());

    pedirDesde.mockResolvedValue([1, 2].map(movimiento));
    await vi.waitFor(async () => {
        await sincronizador.ponerseAlDia();
        expect(aplicados).toEqual([1, 2]);
    });
});
