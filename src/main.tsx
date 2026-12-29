import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

// Render immediately with a top-level ErrorBoundary so crashes show real errors
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

// Fire-and-forget Service Worker policy AFTER first render (never blocks startup)
function runServiceWorkerPolicy(): void {
  if (typeof window === 'undefined') return;

  if (Capacitor.isNativePlatform()) {
    try {
      if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
        void navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((reg) => reg.unregister().catch(() => false))))
          .catch(() => {});
      }
    } catch {
      // ignore SW unregister errors in restricted webviews
    }

    try {
      if ('caches' in window && typeof window.caches.keys === 'function') {
        void window.caches
          .keys()
          .then((names) => Promise.all(names.map((name) => window.caches.delete(name).catch(() => false))))
          .catch(() => {});
      }
    } catch {
      // ignore Cache API errors
    }
    return;
  }

  // Standard web / PWA: keep offline support and auto-update active
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    try {
      registerSW({ immediate: true });
    } catch {
      // ignore PWA registration errors
    }
  }
}

window.setTimeout(runServiceWorkerPolicy, 0);
