// Component tests (Priority 14): React components rendered in jsdom with Testing Library.
// Unit tests of plain modules stay on node --test (npm run test:unit).
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['tests/components/**/*.test.{js,jsx}'],
    setupFiles: ['tests/components/setup.js'],
  },
});
