import '@fontsource-variable/bricolage-grotesque';
import './estilos.css';

import { crearApi } from './servidor/api.js';
import { crearRealtime } from './servidor/realtime.js';
import { crear } from './ui/dom.js';
import { iniciarRutas, irA } from './ui/rutas.js';
import { vistaAcceso } from './ui/vistas/acceso.js';
import { vistaComoJugar } from './ui/vistas/comoJugar.js';
import { vistaInicio } from './ui/vistas/inicio.js';
import { vistaOnline, vistaPractica } from './ui/vistas/partida.js';

// Las claves están en el archivo .env (en local) o en las variables de Vercel
const url = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const clave = import.meta.env.VITE_SUPABASE_CLAVE;

// Sin claves se puede practicar contra el robot, pero no jugar en línea
const api = url && clave ? crearApi({ url, clave }) : null;
const realtime = api && crearRealtime({ url, clave, obtenerToken: api.obtenerToken });

// ---------- AVISOS ----------

const aviso = document.getElementById('aviso');
let ocultarAviso = null;

function avisar(texto) {
    aviso.textContent = texto;
    aviso.classList.add('visible');
    clearTimeout(ocultarAviso);
    ocultarAviso = setTimeout(() => aviso.classList.remove('visible'), 4000);
}

// Muestra un error y, si la sesión ya no vale, lleva a la pantalla de entrar
function fallar(error) {
    avisar(error.message);
    if (error.codigo === 'sin_sesion') irA('/entrar');
}

// ---------- MENÚ ----------

function pintarMenu() {
    const sesion = api?.leerSesion();
    const enlace = (ruta, texto) => crear('a', {
        href: `#${ruta}`,
        'aria-current': (location.hash.slice(1) || '/') === ruta ? 'page' : null
    }, texto);

    document.getElementById('menu').replaceChildren(
        enlace('/', 'Jugar'),
        enlace('/practica', 'Practicar'),
        enlace('/como-jugar', 'Cómo jugar'),
        sesion
            ? crear('button', { type: 'button', class: 'enlace', onclick: cerrarSesion }, 'Salir')
            : enlace('/entrar', 'Entrar')
    );
}

async function cerrarSesion() {
    await api.salir();
    irA('/');
}

// ---------- RUTAS ----------

const contexto = { api, realtime, avisar, fallar, irA };

iniciarRutas({
    contenedor: document.getElementById('pantalla'),
    alNavegar: pintarMenu,
    rutas: [
        [/^\/$/, () => vistaInicio(contexto)],
        [/^\/entrar$/, () => vistaAcceso(contexto)],
        [/^\/como-jugar$/, () => vistaComoJugar()],
        [/^\/practica$/, () => vistaPractica(contexto)],
        [/^\/partida\/([0-9a-f-]{36})$/, (id) => vistaOnline(contexto, id)]
    ]
});
