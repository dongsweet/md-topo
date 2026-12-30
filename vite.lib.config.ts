import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist-lib',
    emptyOutDir: true,
    sourcemap: false,
    lib: {
      entry: {
        core: 'src/core/index.ts',
        markdown: 'src/markdown/plugin.ts',
      },
      formats: ['es', 'cjs'],
      fileName: (format, entryName) =>
        format === 'es' ? `${entryName}.mjs` : `${entryName}.cjs`,
    },
    rollupOptions: {
      external: ['markdown-it'],
    },
  },
});
