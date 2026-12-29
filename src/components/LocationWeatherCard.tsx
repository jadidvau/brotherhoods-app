import { useEffect, useState } from 'react';
import {
  Calendar,
  Cloud,
  CloudRain,
  Droplets,
  MapPin,
  RefreshCw,
  Sun,
  Wind,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useToast } from '../context/ToastContext';
import {
  fetchLiveWeather,
  getWeatherLabel,
  resolveAreaName,
  type WeatherData,
} from '../services/weatherService';
import { toLocalDigits } from '../utils/format';

const CACHE_KEY = 'bh_last_location';

function WeatherIcon({ code, className }: { code: number; className?: string }) {
  if (code >= 51 && code <= 99) return <CloudRain className={className} />;
  if (code >= 2 && code <= 48) return <Cloud className={className} />;
  return <Sun className={className} />;
}

export function LocationWeatherCard() {
  const { profile, firebaseUser } = useAuth();
  const { lang, t } = useLanguage();
  const { showToast } = useToast();

  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(false);
  const [showRationale, setShowRationale] = useState(false);
  const [manualArea, setManualArea] = useState('');
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 60_000);
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const liveDateLabel = now.toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const liveTimeLabel = now.toLocaleTimeString(lang === 'bn' ? 'bn-BD' : 'en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

  const loadForCoords = async (lat: number, lng: number, areaName?: string, persistToProfile = false) => {
    setLoading(true);
    try {
      const data = await fetchLiveWeather(lat, lng, areaName);
      setWeather(data);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ lat, lng, areaName: data.areaName }));
      } catch {
        // ignore
      }
      if (persistToProfile && db && firebaseUser?.uid && profile) {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          location: { lat, lng, areaName: data.areaName, updatedAt: new Date().toISOString() },
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'public_members', firebaseUser.uid), {
          areaName: data.areaName,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      showToast(t('weatherUnavailable'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (profile?.location?.lat && profile?.location?.lng) {
      void loadForCoords(profile.location.lat, profile.location.lng, profile.location.areaName);
      return;
    }
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as { lat: number; lng: number; areaName?: string };
        if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
          void loadForCoords(parsed.lat, parsed.lng, parsed.areaName);
        }
      }
    } catch {
      // ignore
    }
  }, [profile?.location?.lat, profile?.location?.lng]);

  const requestGPS = () => {
    setShowRationale(false);
    if (!navigator.geolocation) {
      showToast(t('geolocationUnsupported'), 'error');
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        const area = await resolveAreaName(latitude, longitude);
        await loadForCoords(latitude, longitude, area, Boolean(profile));
      },
      () => {
        setLoading(false);
        showToast(t('locationPermissionDenied'), 'info');
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  };

  const handleManualSearch = async () => {
    const q = manualArea.trim();
    if (!q) return;
    setLoading(true);
    setShowRationale(false);
    try {
      const res = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&format=json`
      );
      const data = (await res.json()) as {
        results?: { latitude: number; longitude: number; name: string; country?: string }[];
      };
      const match = data.results?.[0];
      if (!match) {
        showToast(t('areaNotFound'), 'error');
        setLoading(false);
        return;
      }
      const label = [match.name, match.country].filter(Boolean).join(', ');
      await loadForCoords(match.latitude, match.longitude, label, Boolean(profile));
      setManualArea('');
    } catch {
      setLoading(false);
      showToast(t('cityResolveError'), 'error');
    }
  };

  return (
    <>
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {weather?.areaName || t('weatherTitle')}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 pl-6">
              <Calendar className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate font-medium">{liveDateLabel}</span>
              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                {liveTimeLabel}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {weather && (
              <button
                onClick={() => setShowRationale(true)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label={t('enableLocation')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {!weather && !loading && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {t('weatherUnavailable')}
            </p>
            <button
              onClick={() => setShowRationale(true)}
              className="min-h-[38px] px-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold whitespace-nowrap shrink-0 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors"
            >
              {t('enableLocation')}
            </button>
          </div>
        )}

        {loading && !weather && (
          <div className="space-y-2">
            <div className="h-8 w-28 rounded-lg skeleton" />
            <div className="h-3 w-full rounded-lg skeleton" />
          </div>
        )}

        {weather && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center">
                  <WeatherIcon
                    code={weather.weatherCode}
                    className="w-6 h-6 text-amber-500"
                  />
                </div>
                <div>
                  <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-none">
                    {toLocalDigits(weather.temperature, lang)}°C
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {getWeatherLabel(weather.weatherCode, lang)} · {toLocalDigits(weather.tempMin, lang)}°/{toLocalDigits(weather.tempMax, lang)}°
                  </div>
                </div>
              </div>
              <div className="text-right space-y-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <div className="flex items-center justify-end gap-1">
                  <Droplets className="w-3.5 h-3.5 text-sky-500" />
                  <span>{toLocalDigits(weather.humidity, lang)}%</span>
                </div>
                <div className="flex items-center justify-end gap-1">
                  <Wind className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{toLocalDigits(weather.windSpeed, lang)} km/h</span>
                </div>
              </div>
            </div>

            {weather.daily.length > 0 && (
              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                {weather.daily.map((day) => {
                  const weekday = new Date(day.date).toLocaleDateString(
                    lang === 'bn' ? 'bn-BD' : 'en-US',
                    { weekday: 'short' }
                  );
                  return (
                    <div
                      key={day.date}
                      className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-2.5 py-2 text-center"
                    >
                      <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {weekday}
                      </div>
                      <WeatherIcon
                        code={day.weatherCode}
                        className="w-4 h-4 mx-auto my-1 text-amber-500"
                      />
                      <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                        {toLocalDigits(day.tempMax, lang)}° / {toLocalDigits(day.tempMin, lang)}°
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {showRationale && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 animate-sheet-up space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center">
                  <MapPin className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t('locationPermissionTitle')}
                </h3>
              </div>
              <button
                onClick={() => setShowRationale(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t('locationPermissionBody')}
            </p>
            <button
              onClick={requestGPS}
              className="w-full min-h-[44px] rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-sm font-semibold transition-colors"
            >
              {t('enableLocation')}
            </button>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualArea}
                onChange={(e) => setManualArea(e.target.value)}
                placeholder={t('manualAreaPlaceholder')}
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                onClick={() => void handleManualSearch()}
                className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold"
              >
                {t('save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
