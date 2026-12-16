import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ESPERA_MAXIMA, LATIDO, crearRealtime } from '../src/servidor/realtime.js';

// WebSocket de mentira: guarda lo que se envía y permite simular al servidor
class SocketFalso {
    static creados = [];

    constructor(direccion) {
        this.direccion = direccion;
        this.readyState = 0;
        this.enviados = [];
        SocketFalso.creados.push(this);
    }

    send(texto) { this.enviados.push(JSON.parse(texto)); }

    async abrir() {
        this.readyState = 1;
        this.onopen();
        await vi.advanceTimersByTimeAsync(0);
    }

    cortar() {
        this.readyState = 3;
        this.onclose();
    }

    recibir(mensaje) { this.onmessage({ data: JSON.stringify(mensaje) }); }

    // El servidor acepta o rechaza la última entrada en un canal
    responder(status) {
        const { topic, ref } = this.entradas().at(-1);
        this.recibir({ topic, event: 'phx_reply', payload: { status }, ref });
    }

    entradas() { return this.enviados.filter(({ event }) => event === 'phx_join'); }
}

const ultimoSocket = () => SocketFalso.creados.at(-1);

let obtenerToken;
let realtime;
let oyente;

beforeEach(() => {
    vi.useFakeTimers();
    SocketFalso.creados = [];
    obtenerToken = vi.fn().mockResolvedValue('token');
    oyente = { alRecibir: vi.fn(), alUnirse: vi.fn() };
    realtime = crearRealtime({
        url: 'https://prueba.supabase.co', clave: 'publica', obtenerToken, WebSocket: SocketFalso
    });
});

afterEach(() => vi.useRealTimers());

describe('conexión', () => {
    test('se conecta y entra en el canal privado con el token', async () => {
        realtime.suscribir('sala', oyente);
        expect(ultimoSocket().direccion)
            .toBe('wss://prueba.supabase.co/realtime/v1/websocket?apikey=publica&vsn=1.0.0');

        await ultimoSocket().abrir();
        expect(ultimoSocket().enviados).toEqual([{
            topic: 'realtime:sala',
            event: 'phx_join',
            payload: {
                config: {
                    broadcast: { ack: false, self: false }, presence: { enabled: false }, private: true
                },
                access_token: 'token'
            },
            ref: '1',
            join_ref: '1'
        }]);
        expect(oyente.alUnirse).not.toHaveBeenCalled();

        ultimoSocket().responder('ok');
        expect(oyente.alUnirse).toHaveBeenCalledOnce();
    });

    test('envía latidos', async () => {
        realtime.suscribir('sala', oyente);
        await ultimoSocket().abrir();
        vi.advanceTimersByTime(LATIDO);
        expect(ultimoSocket().enviados.at(-1)).toMatchObject({ topic: 'phoenix', event: 'heartbeat' });
    });

    test('usa un solo socket para todos los canales', async () => {
        realtime.suscribir('sala', oyente);
        realtime.suscribir('partida:1', oyente); // todavía conectando
        await ultimoSocket().abrir();
        realtime.suscribir('partida:2', oyente); // ya conectado
        await vi.advanceTimersByTimeAsync(0);

        expect(SocketFalso.creados).toHaveLength(1);
        expect(ultimoSocket().entradas().map(({ topic }) => topic))
            .toEqual(['realtime:sala', 'realtime:partida:1', 'realtime:partida:2']);
    });

    test('por defecto usa el WebSocket del navegador', () => {
        vi.stubGlobal('WebSocket', SocketFalso);
        crearRealtime({ url: 'http://localhost', clave: 'x', obtenerToken }).suscribir('sala', oyente);
        expect(ultimoSocket().direccion).toMatch(/^ws:\/\/localhost/);
        vi.unstubAllGlobals();
    });
});

describe('mensajes', () => {
    beforeEach(async () => {
        realtime.suscribir('sala', oyente);
        await ultimoSocket().abrir();
    });

    test('entrega los avisos a su canal', () => {
        ultimoSocket().recibir({
            topic: 'realtime:sala',
            event: 'broadcast',
            payload: { type: 'broadcast', event: 'cambio', payload: { a: 1 } },
            ref: null
        });
        expect(oyente.alRecibir).toHaveBeenCalledWith('cambio', { a: 1 });
    });

    test.each([
        ['de otros canales', { topic: 'phoenix', event: 'phx_reply', payload: { status: 'ok' }, ref: '1' }],
        ['de una entrada anterior', { topic: 'realtime:sala', event: 'phx_close', payload: {}, ref: '99' }],
        ['que no entiende', { topic: 'realtime:sala', event: 'system', payload: {}, ref: '1' }]
    ])('ignora los mensajes %s', async (_, mensaje) => {
        ultimoSocket().recibir(mensaje);
        await vi.advanceTimersByTimeAsync(ESPERA_MAXIMA);
        expect(oyente.alUnirse).not.toHaveBeenCalled();
        expect(ultimoSocket().entradas()).toHaveLength(1);
    });
});

describe('fallos', () => {
    test('si se corta, vuelve a conectar y a entrar', async () => {
        realtime.suscribir('sala', oyente);
        await ultimoSocket().abrir();
        ultimoSocket().responder('ok');
        ultimoSocket().cortar();

        await vi.advanceTimersByTimeAsync(1000);
        expect(SocketFalso.creados).toHaveLength(2);
        await ultimoSocket().abrir();
        ultimoSocket().responder('ok');
        expect(oyente.alUnirse).toHaveBeenCalledTimes(2);
    });

    test('cada vez espera más, hasta un máximo', async () => {
        realtime.suscribir('sala', oyente);
        for (const espera of [1000, 2000, 4000, 8000, ESPERA_MAXIMA, ESPERA_MAXIMA]) {
            const creados = SocketFalso.creados.length;
            ultimoSocket().cortar();
            await vi.advanceTimersByTimeAsync(espera - 1);
            expect(SocketFalso.creados).toHaveLength(creados);
            await vi.advanceTimersByTimeAsync(1);
            expect(SocketFalso.creados).toHaveLength(creados + 1);
        }
    });

    test.each(['rechaza', 'expulsa', 'tiene un error'])('si el servidor %s, vuelve a entrar', async (caso) => {
        realtime.suscribir('sala', oyente);
        await ultimoSocket().abrir();
        if (caso === 'rechaza') ultimoSocket().responder('error');
        if (caso === 'expulsa') {
            ultimoSocket().recibir({ topic: 'realtime:sala', event: 'phx_close', payload: {}, ref: '1' });
        }
        if (caso === 'tiene un error') {
            ultimoSocket().recibir({ topic: 'realtime:sala', event: 'phx_error', payload: {}, ref: null });
        }

        await vi.advanceTimersByTimeAsync(1000);
        expect(ultimoSocket().entradas()).toHaveLength(2);
        expect(SocketFalso.creados).toHaveLength(1);
    });

    test('si no consigue el token lo intenta más tarde', async () => {
        obtenerToken.mockRejectedValueOnce(new Error('sin red'));
        realtime.suscribir('sala', oyente);
        await ultimoSocket().abrir();
        expect(ultimoSocket().entradas()).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(1000);
        expect(ultimoSocket().entradas()).toHaveLength(1);
    });

    test('si se corta mientras espera el token no envía nada', async () => {
        let entregar;
        obtenerToken.mockReturnValueOnce(new Promise((resolver) => { entregar = resolver; }));
        realtime.suscribir('sala', oyente);
        const socket = ultimoSocket();
        await socket.abrir();
        socket.cortar();
        entregar('token');
        await vi.advanceTimersByTimeAsync(0);
        expect(socket.enviados).toHaveLength(0);
    });
});

describe('dejar de escuchar', () => {
    test('sale del canal y no reconecta si no queda ninguno', async () => {
        const salir = realtime.suscribir('sala', oyente);
        await ultimoSocket().abrir();
        salir();
        expect(ultimoSocket().enviados.at(-1)).toMatchObject({
            topic: 'realtime:sala', event: 'phx_leave', join_ref: '1'
        });

        ultimoSocket().cortar();
        await vi.advanceTimersByTimeAsync(ESPERA_MAXIMA);
        expect(SocketFalso.creados).toHaveLength(1);
    });

    test('si todavía no había entrado no envía nada', async () => {
        realtime.suscribir('sala', oyente)();
        await ultimoSocket().abrir();
        expect(ultimoSocket().enviados).toHaveLength(0);
    });

    test('no afecta a una suscripción más nueva del mismo tema', async () => {
        const salirDeLaVieja = realtime.suscribir('sala', { ...oyente });
        realtime.suscribir('sala', oyente);
        salirDeLaVieja();
        await ultimoSocket().abrir();
        expect(ultimoSocket().entradas()).toHaveLength(1);
    });
});
