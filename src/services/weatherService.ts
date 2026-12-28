export interface DailyForecast {
  date: string;
  tempMin: number;
  tempMax: number;
  weatherCode: number;
}

export interface WeatherData {
  temperature: number;
  humidity: number;
  windSpeed: number;
  tempMin: number;
  tempMax: number;
  weatherCode: number;
  areaName: string;
  daily: DailyForecast[];
  fetchedAt: number;
}

const WMO_LABELS: Record<number, { en: string; bn: string }> = {
  0: { en: 'Clear sky', bn: 'পরিষ্কার আকাশ' },
  1: { en: 'Mainly clear', bn: 'প্রধানত পরিষ্কার' },
  2: { en: 'Partly cloudy', bn: 'আংশিক মেঘলা' },
  3: { en: 'Overcast', bn: 'মেঘাচ্ছন্ন' },
  45: { en: 'Foggy', bn: 'কুয়াশাচ্ছন্ন' },
  48: { en: 'Depositing rime fog', bn: 'ঘন কুয়াশা' },
  51: { en: 'Light drizzle', bn: 'হালকা গুঁড়ি বৃষ্টি' },
  53: { en: 'Drizzle', bn: 'গুঁড়ি বৃষ্টি' },
  55: { en: 'Heavy drizzle', bn: 'ভারী গুঁড়ি বৃষ্টি' },
  61: { en: 'Light rain', bn: 'হালকা বৃষ্টি' },
  63: { en: 'Moderate rain', bn: 'মাঝারি বৃষ্টি' },
  65: { en: 'Heavy rain', bn: 'ভারী বৃষ্টি' },
  71: { en: 'Light snow', bn: 'হালকা তুষারপাত' },
  80: { en: 'Rain showers', bn: 'দমকা বৃষ্টি' },
  81: { en: 'Moderate showers', bn: 'মাঝারি বর্ষণ' },
  82: { en: 'Heavy showers', bn: 'প্রবল বর্ষণ' },
  95: { en: 'Thunderstorm', bn: 'বজ্রবৃষ্টি' },
  96: { en: 'Thunderstorm & hail', bn: 'শিলাবৃষ্টি ও বজ্রপাত' },
  99: { en: 'Severe thunderstorm', bn: 'তীব্র বজ্রঝড়' },
};

export function getWeatherLabel(code: number, lang: 'en' | 'bn'): string {
  return WMO_LABELS[code]?.[lang] ?? (lang === 'bn' ? 'স্বাভাবিক আবহাওয়া' : 'Fair weather');
}

export async function resolveAreaName(lat: number, lng: number): Promise<string> {
  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`
    );
    if (!res.ok) return `${lat.toFixed(2)}, ${lng.toFixed(2)}`;
    const data = (await res.json()) as {
      locality?: string;
      city?: string;
      principalSubdivision?: string;
    };
    const parts = [data.locality || data.city, data.principalSubdivision].filter(Boolean);
    return parts.join(', ') || `${lat.toFixed(2)}, ${lng.toFixed(2)}`;
  } catch {
    return `${lat.toFixed(2)}, ${lng.toFixed(2)}`;
  }
}

export async function fetchLiveWeather(lat: number, lng: number, areaName?: string): Promise<WeatherData> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}` +
    `&longitude=${encodeURIComponent(lng)}` +
    `&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min` +
    `&timezone=auto&forecast_days=4`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Failed to fetch live weather forecast');
  }
  const json = (await res.json()) as {
    current: {
      temperature_2m: number;
      relative_humidity_2m: number;
      weather_code: number;
      wind_speed_10m: number;
    };
    daily: {
      time: string[];
      weather_code: number[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
    };
  };

  const resolvedArea = areaName || (await resolveAreaName(lat, lng));
  const daily: DailyForecast[] = json.daily.time.slice(1, 4).map((date, idx) => ({
    date,
    tempMin: Math.round(json.daily.temperature_2m_min[idx + 1] ?? 0),
    tempMax: Math.round(json.daily.temperature_2m_max[idx + 1] ?? 0),
    weatherCode: json.daily.weather_code[idx + 1] ?? 0,
  }));

  return {
    temperature: Math.round(json.current.temperature_2m),
    humidity: Math.round(json.current.relative_humidity_2m),
    windSpeed: Math.round(json.current.wind_speed_10m),
    tempMin: Math.round(json.daily.temperature_2m_min[0] ?? json.current.temperature_2m),
    tempMax: Math.round(json.daily.temperature_2m_max[0] ?? json.current.temperature_2m),
    weatherCode: json.current.weather_code,
    areaName: resolvedArea,
    daily,
    fetchedAt: Date.now(),
  };
}
