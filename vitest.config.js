import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests run plain Vitest (no Quasar CLI); mirror the '@' → src alias.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
});
