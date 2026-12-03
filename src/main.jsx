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
import useAuthStore from './context/authStore';

// Bootstrap auth session on app load
useAuthStore.getState().init();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <AppRouter />
      {/* Above every route, so toasts show on full-screen screens too, not only the bottom-nav ones */}
      <ToastContainer />
      <OfflineGameSync />
    </AppErrorBoundary>
  </React.StrictMode>
);
