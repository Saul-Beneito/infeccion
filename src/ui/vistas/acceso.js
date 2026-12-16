import { crear } from '../dom.js';

// PANTALLA DE ENTRAR Y REGISTRARSE
// Es el mismo formulario; el registro pide además el nombre.
export function vistaAcceso({ api, avisar, irA }) {
    if (!api) {
        return {
            elemento: crear('section', { class: 'hoja estrecha' },
                crear('h1', {}, 'Falta conectar el servidor'),
                crear('p', {}, 'Para jugar en línea hay que poner las claves de Supabase en el '
                    + 'archivo .env. El README explica cómo.'),
                crear('a', { class: 'boton', href: '#/practica' }, 'Practicar contra el robot'))
        };
    }

    let registrando = false;

    const nombre = crear('input', {
        id: 'nombre', autocomplete: 'nickname', minlength: 2, maxlength: 18, required: true
    });
    const email = crear('input', {
        id: 'email', type: 'email', autocomplete: 'email', required: true
    });
    const password = crear('input', {
        id: 'password', type: 'password', minlength: 6, required: true
    });

    const campo = (input, texto) =>
        crear('div', { class: 'campo' }, crear('label', { for: input.id }, texto), input);

    const campoNombre = campo(nombre, 'Nombre de jugador');
    const titulo = crear('h1');
    const error = crear('p', { class: 'error', role: 'alert' });
    const enviar = crear('button', { class: 'boton', type: 'submit' });
    const cambiar = crear('button', { class: 'enlace', type: 'button', onclick: alternar });

    const formulario = crear('form', { onsubmit: acceder },
        campoNombre, campo(email, 'Email'), campo(password, 'Contraseña'), error, enviar);

    function pintar() {
        titulo.textContent = registrando ? 'Crear cuenta' : 'Entrar';
        enviar.textContent = registrando ? 'Crear cuenta' : 'Entrar';
        cambiar.textContent = registrando ? 'Ya tengo cuenta' : 'No tengo cuenta';
        campoNombre.hidden = !registrando;
        nombre.disabled = !registrando;
        password.autocomplete = registrando ? 'new-password' : 'current-password';
        error.textContent = '';
    }

    function alternar() {
        registrando = !registrando;
        pintar();
    }

    async function acceder(evento) {
        evento.preventDefault();
        enviar.disabled = true;
        error.textContent = '';

        try {
            const sesion = registrando
                ? await api.registrar(nombre.value.trim(), email.value.trim(), password.value)
                : await api.entrar(email.value.trim(), password.value);

            if (sesion) {
                irA('/');
            } else {
                avisar('Te hemos enviado un email. Confírmalo y entra.');
                alternar();
            }
        } catch (fallo) {
            error.textContent = fallo.message;
        }
        enviar.disabled = false;
    }

    pintar();
    return { elemento: crear('section', { class: 'hoja estrecha' }, titulo, formulario, cambiar) };
}
