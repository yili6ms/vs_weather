import { describe, expect, it } from 'vitest';
import { escapeHtml, round, weatherCodeToDescription } from '../src/utils';

describe('weatherCodeToDescription', () => {
  it('returns a description for known codes', () => {
    expect(weatherCodeToDescription(0)).toBe('Clear sky');
    expect(weatherCodeToDescription(95)).toBe('Thunderstorm');
  });

  it('falls back to code text for unknown values', () => {
    expect(weatherCodeToDescription(123)).toBe('Weather code 123');
  });

  it('handles missing codes', () => {
    expect(weatherCodeToDescription()).toBe('Unknown conditions');
  });
});

describe('round', () => {
  it('rounds numeric values', () => {
    expect(round(12.4)).toBe(12);
    expect(round(12.6)).toBe(13);
  });

  it('returns 0 for invalid values', () => {
    expect(round(undefined)).toBe(0);
    expect(round(Number.NaN)).toBe(0);
  });
});

describe('escapeHtml', () => {
  it('escapes special characters', () => {
    expect(escapeHtml(`<div class="x">Tom & Jerry</div>`)).toBe(
      '&lt;div class=&quot;x&quot;&gt;Tom &amp; Jerry&lt;/div&gt;'
    );
  });
});
