import * as vscode from 'vscode';
import { escapeHtml, round, weatherCodeToDescription } from './utils';

const GEO_URL = 'https://ipapi.co/json/';
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';

export function activate(context: vscode.ExtensionContext) {
  const provider = new WeatherViewProvider(context);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(WeatherViewProvider.viewType, provider),
    vscode.commands.registerCommand('vsWeather.refresh', () => provider.refresh())
  );
}

export function deactivate() {
  // no-op
}

class WeatherViewProvider implements vscode.WebviewViewProvider {
  static readonly viewType = 'vsWeather.view';

  private view?: vscode.WebviewView;
  private refreshTimer?: NodeJS.Timeout;

  constructor(private readonly context: vscode.ExtensionContext) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;

    view.webview.options = {
      enableScripts: true
    };

    view.webview.html = this.renderHtml('Loading weather...');

    const config = vscode.workspace.getConfiguration('vsWeather');
    const intervalMinutes = Math.max(5, config.get<number>('refreshIntervalMinutes', 30));

    this.refresh();

    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
    }

    this.refreshTimer = setInterval(() => this.refresh(), intervalMinutes * 60 * 1000);
    this.context.subscriptions.push({ dispose: () => this.refreshTimer && clearInterval(this.refreshTimer) });

    view.onDidDispose(() => {
      if (this.refreshTimer) {
        clearInterval(this.refreshTimer);
      }
    });
  }

  async refresh(): Promise<void> {
    if (!this.view) {
      return;
    }

    try {
      this.view.webview.html = this.renderHtml('Fetching location...');
      const location = await this.getLocation();

      this.view.webview.html = this.renderHtml('Fetching weather...');
      const weather = await this.getWeather(location.latitude, location.longitude);

      const units = this.getUnits();
      const tempUnit = units === 'f' ? '°F' : '°C';
      const windUnit = units === 'f' ? 'mph' : 'km/h';

      const content = `
        <div class="stack">
          <div class="location">${escapeHtml(location.label)}</div>
          <div class="temp">${weather.temperature}${tempUnit}</div>
          <div class="feels">Feels like ${weather.apparent}${tempUnit}</div>
          <div class="condition">${weather.description}</div>
          <div class="meta">Wind: ${weather.wind}${windUnit}</div>
          <div class="meta">Updated: ${weather.updated}</div>
        </div>
      `;

      this.view.webview.html = this.renderHtml(content);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      this.view.webview.html = this.renderHtml(`Error: ${escapeHtml(message)}`);
    }
  }

  private getUnits(): 'c' | 'f' {
    const config = vscode.workspace.getConfiguration('vsWeather');
    const units = config.get<string>('units', 'c');
    return units === 'f' ? 'f' : 'c';
  }

  private async getLocation(): Promise<{ latitude: number; longitude: number; label: string }> {
    const response = await fetch(GEO_URL, { headers: { 'User-Agent': 'vs-weather' } });
    if (!response.ok) {
      throw new Error(`Location lookup failed (${response.status})`);
    }

    const data = (await response.json()) as {
      city?: string;
      region?: string;
      country_name?: string;
      latitude?: number;
      longitude?: number;
    };

    if (data.latitude == null || data.longitude == null) {
      throw new Error('Location lookup missing coordinates');
    }

    const labelParts = [data.city, data.region, data.country_name].filter(Boolean);
    const label = labelParts.join(', ') || 'Unknown location';

    return { latitude: data.latitude, longitude: data.longitude, label };
  }

  private async getWeather(latitude: number, longitude: number): Promise<{
    temperature: number;
    apparent: number;
    wind: number;
    description: string;
    updated: string;
  }> {
    const units = this.getUnits();
    const params = new URLSearchParams({
      latitude: latitude.toString(),
      longitude: longitude.toString(),
      current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m',
      timezone: 'auto',
      temperature_unit: units === 'f' ? 'fahrenheit' : 'celsius',
      wind_speed_unit: units === 'f' ? 'mph' : 'kmh'
    });

    const response = await fetch(`${WEATHER_URL}?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`Weather lookup failed (${response.status})`);
    }

    const data = (await response.json()) as {
      current?: {
        time?: string;
        temperature_2m?: number;
        apparent_temperature?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
    };

    if (!data.current) {
      throw new Error('Weather lookup missing current conditions');
    }

    const updated = data.current.time ? new Date(data.current.time).toLocaleString() : 'Unknown';

    return {
      temperature: round(data.current.temperature_2m),
      apparent: round(data.current.apparent_temperature),
      wind: round(data.current.wind_speed_10m),
      description: weatherCodeToDescription(data.current.weather_code),
      updated
    };
  }

  private renderHtml(content: string): string {
    return `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>VS Weather</title>
        <style>
          :root {
            color-scheme: light dark;
          }
          body {
            font-family: "Segoe UI", sans-serif;
            margin: 0;
            padding: 16px;
          }
          .stack {
            display: flex;
            flex-direction: column;
            gap: 8px;
          }
          .location {
            font-weight: 600;
            font-size: 1rem;
          }
          .temp {
            font-size: 2.4rem;
            font-weight: 700;
          }
          .feels,
          .condition,
          .meta {
            font-size: 0.9rem;
            opacity: 0.8;
          }
        </style>
      </head>
      <body>
        <div>${content}</div>
      </body>
      </html>
    `;
  }
}
