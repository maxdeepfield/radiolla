import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Let tests mock React Native before Vite tries to parse its Flow entry point.
    server: { deps: { external: ['react-native'] } },
    globals: true,
    environment: 'node',
    include: ['**/*.test.ts'],
    exclude: ['node_modules', 'dist', 'android', 'release'],
  },
});
