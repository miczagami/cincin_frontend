/**
 * Starts error monitoring from the build variables. src/main.jsx imports this first, so that
 * errors raised while the other modules load are reported too.
 */
import { startErrorMonitoring } from './services/errorMonitoring.js';

startErrorMonitoring(import.meta.env);
