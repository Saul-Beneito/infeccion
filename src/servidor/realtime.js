// COMUNICACIÓN CON SUPABASE POR WEBSOCKET (sin SDK)
//
// Supabase Realtime usa el protocolo de Phoenix. Cada mensaje es un JSON:
//    { topic, event, payload, ref, join_ref }
// "ref" numera los mensajes y "join_ref" dice de qué entrada al canal son.
//
// Hay un solo WebSocket para toda la web y, dentro, un canal por cada tema:
//    phx_join   entrar en un canal   ->  contesta phx_reply con el mismo ref
//    phx_leave  salir del canal
//    heartbeat  "sigo aquí"; sin él, el servidor corta la conexión
//    broadcast  avisos que envía la base de datos con realtime.send()

export const LATIDO = 25000;
export const ESPERA_MAXIMA = 10000;

const ABIERTO = 1; // WebSocket.OPEN

export function crearRealtime({ url, clave, obtenerToken, WebSocket = globalThis.WebSocket }) {
    const direccion = `${url.replace('http', 'ws')}/realtime/v1/websocket`
        + `?apikey=${encodeURIComponent(clave)}&vsn=1.0.0`;

    const canales = new Map(); // tema -> { alRecibir, alUnirse, ref }
    let socket = null;
    let contador = 0;
    let fallos = 0;
    let latido = null;
    let reintento = null;

    const abierto = () => socket?.readyState === ABIERTO;

    function enviar(topic, event, payload = {}, entrada = null) {
        contador += 1;
        const ref = String(contador);
        const join_ref = event === 'phx_join' ? ref : entrada;
        socket.send(JSON.stringify({ topic, event, payload, ref, join_ref }));
        return ref;
    }

    // ---------- CONEXIÓN ----------

    function conectar() {
        socket = new WebSocket(direccion);

        socket.onopen = () => {
            latido = setInterval(() => enviar('phoenix', 'heartbeat'), LATIDO);
            entrarEnPendientes();
        };
        socket.onmessage = ({ data }) => recibir(JSON.parse(data));
        socket.onclose = () => {
            clearInterval(latido);
            socket = null;
            canales.forEach((canal) => { canal.ref = null; });
            if (canales.size > 0) reintentar();
        };
    }

    // Espera cada vez más entre intentos: 1 s, 2 s, 4 s... hasta 10 s
    function reintentar() {
        clearTimeout(reintento);
        reintento = setTimeout(() => {
            if (socket) entrarEnPendientes();
            else conectar();
        }, Math.min(1000 * 2 ** fallos, ESPERA_MAXIMA));
        fallos += 1;
    }

    // ---------- CANALES ----------

    // Entra en los canales en los que todavía no se ha pedido entrar
    async function entrarEnPendientes() {
        let token;
        try {
            token = await obtenerToken();
        } catch {
            reintentar();
            return;
        }
        if (!abierto()) return;

        [...canales].filter(([, canal]) => !canal.ref).forEach(([tema, canal]) => {
            canal.ref = enviar(`realtime:${tema}`, 'phx_join', {
                config: {
                    broadcast: { ack: false, self: false },
                    presence: { enabled: false },
                    private: true
                },
                access_token: token
            });
        });
    }

    function recibir({ topic, event, payload, ref }) {
        const canal = canales.get(topic.replace('realtime:', ''));
        if (!canal) return;

        if (event === 'broadcast') {
            canal.alRecibir(payload.event, payload.payload);
            return;
        }

        // Lo demás solo interesa si es de nuestra última entrada: al salir y
        // volver a entrar pueden llegar respuestas de la vez anterior
        if (ref && ref !== canal.ref) return;

        if (event === 'phx_reply' && payload.status === 'ok') {
            fallos = 0;
            canal.alUnirse();
        } else if (['phx_reply', 'phx_error', 'phx_close'].includes(event)) {
            // Rechazado o expulsado (por ejemplo, porque ha caducado el token)
            canal.ref = null;
            reintentar();
        }
    }

    // Escucha un tema y devuelve la función para dejar de escucharlo.
    // alUnirse se llama también tras cada reconexión: es el momento de pedir
    // por HTTP lo que se haya podido perder.
    function suscribir(tema, { alRecibir, alUnirse }) {
        const canal = { alRecibir, alUnirse, ref: null };
        canales.set(tema, canal);

        if (!socket) conectar();
        else if (abierto()) entrarEnPendientes();

        return () => {
            if (canales.get(tema) !== canal) return;
            canales.delete(tema);
            if (abierto() && canal.ref) enviar(`realtime:${tema}`, 'phx_leave', {}, canal.ref);
        };
    }

    return { suscribir };
}
