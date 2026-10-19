import { defineConfig } from 'vitest/config';

// Separate from vite.config.js so the production build config stays
// untouched. jsdom provides localStorage and a DOM for component tests.
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{js,jsx}']
  }
});
