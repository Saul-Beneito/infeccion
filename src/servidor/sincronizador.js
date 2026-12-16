// ORDEN DE LOS MOVIMIENTOS
//
// Los movimientos llegan por dos caminos: los míos en la respuesta HTTP y todos
// por WebSocket. Pueden llegar repetidos, desordenados o perderse. Aquí se
// aplican una sola vez y en orden, y si falta alguno se pide al servidor.
export function crearSincronizador({ pedirDesde, aplicar }) {
    const pendientes = new Map(); // movimientos adelantados, por número
    let ultimo = 0;
    let pidiendo = null;

    function recibir(movimiento) {
        if (movimiento.numero > ultimo) pendientes.set(movimiento.numero, movimiento);

        while (pendientes.has(ultimo + 1)) {
            ultimo += 1;
            const siguiente = pendientes.get(ultimo);
            pendientes.delete(ultimo);
            aplicar(siguiente);
        }

        // Si queda alguno es que hay un hueco. Si falla, ya se repasará después.
        if (pendientes.size > 0) ponerseAlDia().catch(() => null);
    }

    // Pide todo lo que hay después del último movimiento aplicado
    function ponerseAlDia() {
        pidiendo ??= pedirDesde(ultimo)
            .finally(() => { pidiendo = null; })
            .then((movimientos) => movimientos.forEach(recibir));
        return pidiendo;
    }

    return { recibir, ponerseAlDia };
}
