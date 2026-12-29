import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const NATIVE_SW_WIPED_KEY = 'bh_native_sw_wiped_v1';

async function bootstrapServiceWorkerPolicy(): Promise<void> {
  if (typeof window === 'undefined') return;

  if (Capacitor.isNativePlatform()) {
    const hadController = Boolean(navigator.serviceWorker?.controller);
    let unregisteredAny = false;
    let deletedAnyCache = false;

    try {
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        if (registrations.length > 0) {
          const results = await Promise.all(registrations.map((reg) => reg.unregister()));
          unregisteredAny = results.some(Boolean);
        }
      }
    } catch {
      // ignore SW unregister errors in restricted webviews
    }

    try {
      if ('caches' in window) {
        const cacheNames = await window.caches.keys();
        if (cacheNames.length > 0) {
          await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
          deletedAnyCache = true;
        }
      }
    } catch {
      // ignore Cache API errors
    }

    // If an old APK's Service Worker was actively serving stale assets, reload once immediately
    if (hadController && (unregisteredAny || deletedAnyCache)) {
      try {
        if (sessionStorage.getItem(NATIVE_SW_WIPED_KEY) !== '1') {
          sessionStorage.setItem(NATIVE_SW_WIPED_KEY, '1');
          window.location.reload();
        }
      } catch {
        // ignore sessionStorage restrictions
      }
    }
    return;
  }

  // Standard web / PWA: keep offline support and auto-update active
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    registerSW({ immediate: true });
  }
}

void bootstrapServiceWorkerPolicy();

createRoot(document.getElementById('root')!).render(<App />);
