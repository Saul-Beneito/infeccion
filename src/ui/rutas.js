// RUTAS
//
// Se usa la parte de la dirección que va detrás de # (por ejemplo #/practica).
// Cambiarla no recarga la página y no hay que configurar nada en el servidor.
//
// Cada vista devuelve { elemento, cerrar }. "cerrar" es opcional y sirve para
// parar temporizadores y canales al salir de la pantalla.

export function irA(ruta) {
    if (location.hash === `#${ruta}`) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = ruta;
}

export function iniciarRutas({ contenedor, rutas, alNavegar }) {
    let vistaActual = null;

    function navegar() {
        const direccion = location.hash.slice(1) || '/';
        const encontrada = rutas.find(([patron]) => patron.test(direccion));

        if (!encontrada) {
            irA('/');
            return;
        }

        const [patron, crearVista] = encontrada;
        vistaActual?.cerrar?.();
        vistaActual = crearVista(...direccion.match(patron).slice(1));
        contenedor.replaceChildren(vistaActual.elemento);
        window.scrollTo(0, 0);
        alNavegar();
    }

    window.addEventListener('hashchange', navegar);
    navegar();
}
