// COMUNICACIÓN CON SUPABASE POR HTTP (sin SDK)
//
//    /auth/v1  registro, login y renovación de la sesión
//    /rest/v1  tablas, vistas y funciones (PostgREST)
//
// Todo lo de fuera (fetch, almacén y reloj) entra como parámetro, así en los
// tests se puede sustituir por versiones de mentira.

const CLAVE_SESION = 'infeccion.sesion';

// La sesión se renueva un minuto antes de que caduque
const MARGEN = 60000;

export class ErrorServidor extends Error {
    constructor(mensaje, codigo = '', estado = 0) {
        super(mensaje);
        this.name = 'ErrorServidor';
        this.codigo = codigo;
        this.estado = estado;
    }
}

const ERRORES = {
    invalid_credentials: 'Email o contraseña incorrectos.',
    email_not_confirmed: 'Confirma tu email antes de entrar.',
    user_already_exists: 'Ya existe una cuenta con ese email.',
    email_exists: 'Ya existe una cuenta con ese email.',
    weak_password: 'La contraseña es demasiado débil.',
    email_address_invalid: 'Ese email no es válido.',
    over_request_rate_limit: 'Demasiados intentos. Espera unos minutos.',
    over_email_send_rate_limit: 'Demasiados registros. Espera unos minutos.'
};

// Devuelve null si el texto está vacío o no es JSON
function leerJson(texto) {
    try {
        return JSON.parse(texto);
    } catch {
        return null;
    }
}

export function crearApi({
    url,
    clave,
    pedir = (...datos) => fetch(...datos),
    almacen = localStorage,
    reloj = Date.now
}) {
    let renovando = null; // renovación en marcha, para no pedir dos a la vez

    // ---------- PETICIONES ----------

    async function enviar(ruta, { metodo = 'GET', cuerpo, token, devolver } = {}) {
        const cabeceras = { apikey: clave };

        if (token) cabeceras.Authorization = `Bearer ${token}`;
        if (cuerpo) cabeceras['Content-Type'] = 'application/json';
        if (devolver) cabeceras.Prefer = 'return=representation';

        let respuesta;
        try {
            respuesta = await pedir(url + ruta, {
                method: metodo,
                headers: cabeceras,
                body: cuerpo && JSON.stringify(cuerpo)
            });
        } catch {
            throw new ErrorServidor('No se puede conectar con el servidor.', 'sin_conexion');
        }

        const datos = leerJson(await respuesta.text());

        if (!respuesta.ok) {
            const { error_code, code, msg, message } = datos ?? {};
            const codigo = error_code ?? code;
            throw new ErrorServidor(
                ERRORES[codigo] ?? msg ?? message ?? `Error ${respuesta.status} del servidor.`,
                codigo,
                respuesta.status
            );
        }

        return datos;
    }

    // Petición a la base de datos, siempre con la sesión del usuario
    const tabla = async (ruta, opciones) =>
        enviar(`/rest/v1/${ruta}`, { ...opciones, token: await obtenerToken() });

    // ---------- SESIÓN ----------

    const leerSesion = () => leerJson(almacen.getItem(CLAVE_SESION));
    const borrarSesion = () => almacen.removeItem(CLAVE_SESION);

    function guardarSesion({ access_token, refresh_token, expires_in, user }) {
        const sesion = {
            token: access_token,
            renovacion: refresh_token,
            caduca: reloj() + expires_in * 1000,
            id: user.id,
            nombre: user.user_metadata.nombre
        };
        almacen.setItem(CLAVE_SESION, JSON.stringify(sesion));
        return sesion;
    }

    function exigirSesion() {
        const sesion = leerSesion();
        if (!sesion) throw new ErrorServidor('Tienes que iniciar sesión.', 'sin_sesion');
        return sesion;
    }

    async function obtenerToken() {
        const sesion = exigirSesion();
        if (sesion.caduca - MARGEN > reloj()) return sesion.token;

        renovando ??= renovar(sesion).finally(() => {
            renovando = null;
        });
        return renovando;
    }

    async function renovar(sesion) {
        try {
            const datos = await enviar('/auth/v1/token?grant_type=refresh_token', {
                metodo: 'POST',
                cuerpo: { refresh_token: sesion.renovacion }
            });
            return guardarSesion(datos).token;
        } catch (error) {
            // Si es un fallo pasajero se conserva la sesión; si la rechazan, se borra
            if (error.codigo === 'sin_conexion' || error.estado >= 500) throw error;
            borrarSesion();
            throw new ErrorServidor('Tu sesión ha caducado. Vuelve a entrar.', 'sin_sesion');
        }
    }

    // Devuelve null si Supabase pide confirmar el email antes de entrar
    async function registrar(nombre, email, password) {
        const datos = await enviar('/auth/v1/signup', {
            metodo: 'POST',
            cuerpo: { email, password, data: { nombre } }
        });
        return datos.access_token ? guardarSesion(datos) : null;
    }

    async function entrar(email, password) {
        return guardarSesion(await enviar('/auth/v1/token?grant_type=password', {
            metodo: 'POST',
            cuerpo: { email, password }
        }));
    }

    // Aunque el servidor no conteste, en este navegador se cierra la sesión
    async function salir() {
        const { token } = exigirSesion();
        borrarSesion();
        await enviar('/auth/v1/logout?scope=local', { metodo: 'POST', token }).catch(() => null);
    }

    // ---------- PÁGINA PRINCIPAL ----------

    const pedirRanking = () => tabla('ranking?order=puntos.desc,victorias.desc,nombre&limit=10');
    const pedirSala = () => tabla('sala?order=creada_en');

    // ---------- PARTIDAS ----------

    async function crearPartida() {
        const { id } = exigirSesion();
        // Si quedaba una anterior en espera, se cancela
        await tabla(`partidas?jugador1=eq.${id}&estado=eq.esperando`, { metodo: 'DELETE' });

        const [partida] = await tabla('partidas', {
            metodo: 'POST',
            cuerpo: { jugador1: id },
            devolver: true
        });
        return partida;
    }

    // El filtro "estado=eq.esperando" hace que solo entre el primero en llegar:
    // para el segundo la partida ya no cumple el filtro y no se cambia nada
    async function unirse(idPartida) {
        const { id } = exigirSesion();
        const [partida] = await tabla(`partidas?id=eq.${idPartida}&estado=eq.esperando`, {
            metodo: 'PATCH',
            cuerpo: { jugador2: id },
            devolver: true
        });
        if (!partida) throw new ErrorServidor('Esa partida ya no está libre.', 'ocupada');
        return partida;
    }

    async function pedirPartida(idPartida) {
        const [partida] = await tabla(`partidas?id=eq.${idPartida}`
            + '&select=*,uno:perfiles!fk_jugador1(nombre),dos:perfiles!fk_jugador2(nombre)');
        if (!partida) throw new ErrorServidor('Esa partida no existe.', 'no_existe');
        return partida;
    }

    const cancelarPartida = (idPartida) =>
        tabla(`partidas?id=eq.${idPartida}&estado=eq.esperando`, { metodo: 'DELETE' });

    // Señal de vida mientras se espera rival (la hora de verdad la pone el servidor)
    const seguirEsperando = (idPartida) =>
        tabla(`partidas?id=eq.${idPartida}&estado=eq.esperando`, {
            metodo: 'PATCH',
            cuerpo: { visto_en: new Date(reloj()).toISOString() }
        });

    // Lo intentan los dos clientes; gracias al filtro solo cuenta el primero
    const terminarPartida = (idPartida, { puntos1, puntos2, ganador }) =>
        tabla(`partidas?id=eq.${idPartida}&estado=eq.jugando`, {
            metodo: 'PATCH',
            cuerpo: { estado: 'terminada', puntos1, puntos2, ganador }
        });

    // ---------- MOVIMIENTOS ----------

    // Devuelve el movimiento ya numerado y con la hora del servidor
    async function mover(idPartida, casilla) {
        const [movimiento] = await tabla('movimientos', {
            metodo: 'POST',
            cuerpo: { partida_id: idPartida, casilla },
            devolver: true
        });
        return movimiento;
    }

    const pedirMovimientos = (idPartida, desde) =>
        tabla(`movimientos?partida_id=eq.${idPartida}&numero=gt.${desde}&order=numero`);

    // Cuántos ms va adelantado el reloj del servidor. Se supone que contesta a
    // mitad de camino entre que se pide la hora y que llega la respuesta.
    async function medirDesfase() {
        await obtenerToken(); // que una renovación no altere la medida
        const salida = reloj();
        const hora = await tabla('rpc/hora', { metodo: 'POST', cuerpo: {} });
        return Date.parse(hora) - (salida + reloj()) / 2;
    }

    return {
        leerSesion, obtenerToken, registrar, entrar, salir,
        pedirRanking, pedirSala,
        crearPartida, unirse, pedirPartida, cancelarPartida, seguirEsperando, terminarPartida,
        mover, pedirMovimientos, medirDesfase
    };
}
