import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        coverage: {
            // La interfaz (src/ui) no se testea: lo dice el enunciado
            include: ['src/juego/**', 'src/servidor/**'],
            reporter: ['text', 'html'],
            // Si algo baja del 100%, el comando falla y no se puede publicar
            thresholds: { 100: true }
        }
    }
});
