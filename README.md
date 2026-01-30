# VS Weather

Show your current location and weather in a dedicated VS Code sidebar view.

## Features
- Current location label based on IP geolocation
- Current temperature, feels-like, condition, and wind speed
- Auto-refresh with configurable interval
- Celsius/Fahrenheit support

## Usage
Open the Weather view from the Activity Bar. Use `VS Weather: Refresh` to fetch new data on demand.

## Settings
- `vsWeather.units`: `c` for Celsius or `f` for Fahrenheit
- `vsWeather.refreshIntervalMinutes`: Auto-refresh interval (minimum 5 minutes)

## Data sources
- Location: ipapi.co (IP geolocation)
- Weather: Open-Meteo (current conditions)

## Privacy
This extension sends your IP address to ipapi.co to resolve your approximate location, and uses the resulting coordinates to query Open-Meteo. No additional data is collected or stored.

## Release notes
See `CHANGELOG.md`.
