// First, so that error monitoring sees errors from every module after it
import './errorMonitoringStart';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/global.css';
import './i18n';
import AppRouter from './AppRouter';
import AppErrorBoundary from './components/layout/AppErrorBoundary';
import ToastContainer from './components/ui/ToastContainer';
import OfflineGameSync from './components/layout/OfflineGameSync';
import MaintenanceGate from './components/layout/MaintenanceGate';
import ConsentGate from './components/layout/ConsentGate';
import useAuthStore from './context/authStore';
import useAppConfigStore from './context/appConfigStore';
import { fetchAppConfig } from './services/appConfigApi';
import { lockToVisualViewport } from './utils/viewportLock';

// The limits and flags staff set (GET /api/app-config), read now and every so often after
useAppConfigStore.getState().start({ load: fetchAppConfig });
// Bootstrap auth session on app load
useAuthStore.getState().init();
// The app shell follows the visible screen while the iOS keyboard is up
lockToVisualViewport();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppErrorBoundary>
      {/* Over the app while the API is down for maintenance */}
      <MaintenanceGate>
        {/* Over the app while the player must agree to changed Terms or Privacy Policy */}
        <ConsentGate>
          <AppRouter />
        </ConsentGate>
      </MaintenanceGate>
      {/* Above every route, so toasts show on full-screen screens too, not only the bottom-nav ones */}
      <ToastContainer />
      <OfflineGameSync />
    </AppErrorBoundary>
  </React.StrictMode>
);
