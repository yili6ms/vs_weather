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
  private panelIconUri?: string;

  constructor(private readonly context: vscode.ExtensionContext) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.panelIconUri = view.webview
      .asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'resources', 'panel-icon.svg'))
      .toString();

    view.webview.options = {
      enableScripts: true
    };

    view.webview.html = this.renderHtml(`<div class="status">Loading weather...</div>`);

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
      this.view.webview.html = this.renderHtml(`<div class="status">Fetching location...</div>`);
      const location = await this.getLocation();

      this.view.webview.html = this.renderHtml(`<div class="status">Fetching weather...</div>`);
      const weather = await this.getWeather(location.latitude, location.longitude);

      const units = this.getUnits();
      const tempUnit = units === 'f' ? '°F' : '°C';
      const windUnit = units === 'f' ? 'mph' : 'km/h';
      const description = escapeHtml(weather.description);
      const updated = escapeHtml(weather.updated);
      const locationLabel = escapeHtml(location.label);
      const icon = this.weatherIcon(weather.description);

      const content = `
        <div class="panel">
          <div class="card">
            <div class="header">
              <div class="location">
                <img class="panel-icon" src="${this.panelIconUri}" alt="" />
                ${locationLabel}
              </div>
              <div class="updated">Updated ${updated}</div>
            </div>
            <div class="main">
              <div class="temp-wrap">
                <div class="temp">${weather.temperature}<span class="unit">${tempUnit}</span></div>
                <div class="desc">${description}</div>
              </div>
              <div class="icon" aria-hidden="true">${icon}</div>
            </div>
            <div class="chips">
              <div class="chip">
                <span class="label">Feels</span>
                <span class="value">${weather.apparent}${tempUnit}</span>
              </div>
              <div class="chip">
                <span class="label">Wind</span>
                <span class="value">${weather.wind} ${windUnit}</span>
              </div>
            </div>
          </div>
        </div>
      `;

      this.view.webview.html = this.renderHtml(content);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      this.view.webview.html = this.renderHtml(`<div class="status error">Error: ${escapeHtml(message)}</div>`);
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
    const cspSource = this.view?.webview.cspSource ?? '';
    return `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${cspSource} data:;">
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>VS Weather</title>
        <style>
          :root {
            color-scheme: light dark;
            --panel-bg: color-mix(in srgb, var(--vscode-sideBar-background) 86%, transparent);
            --panel-border: color-mix(in srgb, var(--vscode-editor-foreground) 18%, transparent);
            --panel-accent: color-mix(in srgb, var(--vscode-charts-blue) 45%, transparent);
            --text-primary: var(--vscode-editor-foreground);
            --text-muted: color-mix(in srgb, var(--vscode-editor-foreground) 65%, transparent);
            --chip-bg: color-mix(in srgb, var(--vscode-editor-foreground) 8%, transparent);
          }
          body {
            font-family: "Sora", "Fira Sans", "Segoe UI Variable Text", sans-serif;
            margin: 0;
            padding: 18px;
            color: var(--text-primary);
            background: radial-gradient(120% 120% at 0% 0%, var(--panel-accent), transparent 55%),
              radial-gradient(140% 140% at 100% 0%, color-mix(in srgb, var(--vscode-charts-orange) 30%, transparent), transparent 50%),
              var(--vscode-sideBar-background);
          }
          .panel {
            display: flex;
            flex-direction: column;
            gap: 12px;
            min-height: 160px;
            animation: fadeIn 240ms ease-out;
          }
          .card {
            position: relative;
            padding: 16px;
            border-radius: 16px;
            background: var(--panel-bg);
            border: 1px solid var(--panel-border);
            box-shadow: 0 12px 24px color-mix(in srgb, #000 30%, transparent);
            overflow: hidden;
          }
          .card::after {
            content: "";
            position: absolute;
            inset: 0;
            background: linear-gradient(135deg, transparent 0%, color-mix(in srgb, var(--vscode-charts-blue) 18%, transparent) 100%);
            pointer-events: none;
            opacity: 0.35;
          }
          .header {
            display: flex;
            justify-content: space-between;
            gap: 12px;
            align-items: flex-start;
            position: relative;
            z-index: 1;
          }
          .location {
            display: flex;
            align-items: center;
            gap: 8px;
            font-weight: 650;
            font-size: 1.05rem;
            letter-spacing: 0.2px;
          }
          .panel-icon {
            width: 22px;
            height: 22px;
            flex: 0 0 auto;
            filter: drop-shadow(0 4px 8px color-mix(in srgb, #000 30%, transparent));
          }
          .updated {
            font-size: 0.72rem;
            text-transform: uppercase;
            letter-spacing: 0.12em;
            color: var(--text-muted);
            white-space: nowrap;
          }
          .main {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-top: 12px;
            position: relative;
            z-index: 1;
          }
          .temp-wrap {
            display: flex;
            flex-direction: column;
            gap: 4px;
          }
          .temp {
            font-size: 2.8rem;
            font-weight: 700;
            letter-spacing: -0.02em;
          }
          .unit {
            font-size: 1.1rem;
            opacity: 0.75;
            margin-left: 2px;
          }
          .desc {
            font-size: 0.95rem;
            color: var(--text-muted);
          }
          .icon {
            font-size: 2.2rem;
            filter: drop-shadow(0 6px 18px color-mix(in srgb, #000 30%, transparent));
          }
          .chips {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px;
            margin-top: 14px;
            position: relative;
            z-index: 1;
          }
          .chip {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 8px 10px;
            border-radius: 12px;
            background: var(--chip-bg);
            border: 1px solid color-mix(in srgb, var(--vscode-editor-foreground) 10%, transparent);
            font-size: 0.85rem;
          }
          .chip .label {
            color: var(--text-muted);
            font-size: 0.75rem;
            text-transform: uppercase;
            letter-spacing: 0.08em;
          }
          .chip .value {
            font-weight: 600;
          }
          .status {
            display: grid;
            place-items: center;
            min-height: 160px;
            border-radius: 16px;
            border: 1px dashed var(--panel-border);
            color: var(--text-muted);
            font-size: 0.95rem;
            letter-spacing: 0.01em;
          }
          .status.error {
            color: color-mix(in srgb, #e74c3c 80%, var(--text-primary));
            border-color: color-mix(in srgb, #e74c3c 45%, transparent);
          }
          @keyframes fadeIn {
            from {
              opacity: 0;
              transform: translateY(6px);
            }
            to {
              opacity: 1;
              transform: translateY(0);
            }
          }
          @media (prefers-reduced-motion: reduce) {
            .panel {
              animation: none;
            }
          }
        </style>
      </head>
      <body>
        <div>${content}</div>
      </body>
      </html>
    `;
  }

  private weatherIcon(description: string): string {
    const text = description.toLowerCase();
    if (text.includes('thunder')) {
      return '⛈️';
    }
    if (text.includes('snow')) {
      return '❄️';
    }
    if (text.includes('rain') || text.includes('drizzle') || text.includes('shower')) {
      return '🌧️';
    }
    if (text.includes('fog')) {
      return '🌫️';
    }
    if (text.includes('cloud')) {
      return '☁️';
    }
    return '☀️';
  }
}
