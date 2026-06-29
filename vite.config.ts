import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths so the build works under the GitHub Pages subpath
  // (https://<user>.github.io/<repo>/) as well as at the domain root.
  base: './',
  test: {
    globals: true,
    environment: 'jsdom',
  },
});
