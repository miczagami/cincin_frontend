// Shared set-up for the component tests: Testing Library cleans up after each test, and the
// browser features jsdom lacks are stood in for.
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(cleanup);

// Reduced motion unless a test says otherwise (window.__reduceMotion = false)
window.__reduceMotion = true;
window.matchMedia = (query) => ({
  matches: query.includes('prefers-reduced-motion') ? window.__reduceMotion : false,
  media: query,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
});
