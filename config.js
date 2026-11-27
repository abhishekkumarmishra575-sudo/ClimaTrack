const defaults = {
  OPENWEATHER_API_KEY: '',
  OPENMETEO_GEOCODING_URL: 'https://geocoding-api.open-meteo.com/v1/search',
  OPENMETEO_FORECAST_URL: 'https://api.open-meteo.com/v1/forecast',
  OPENWEATHER_CURRENT_URL: 'https://api.openweathermap.org/data/2.5/weather',
  OPENWEATHER_REVERSE_URL: 'https://api.openweathermap.org/geo/1.0/reverse'
};

window.CLIMATRACK_CONFIG_READY = fetch('.env', { cache: 'no-store' })
  .then(response => {
    if (response.status === 404) return '';
    if (!response.ok) throw new Error(`Could not load .env (${response.status}).`);
    return response.text();
  })
  .then(contents => {
    const config = { ...defaults };
    contents.split(/\r?\n/).forEach(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const separator = trimmed.indexOf('=');
      if (separator < 1) return;
      const name = trimmed.slice(0, separator).trim();
      let value = trimmed.slice(separator + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (Object.prototype.hasOwnProperty.call(config, name)) config[name] = value;
    });
    return config;
  });
