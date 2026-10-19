import { describe, it, expect } from 'vitest';
import { getLanguage, DEFAULT_LANGUAGE, LANGUAGES } from './languages.js';

describe('getLanguage', () => {
  it('returns a known language unchanged', () => {
    expect(getLanguage('python')).toBe('python');
    expect(getLanguage('javascript')).toBe('javascript');
  });

  it('falls back to the default for an unknown language', () => {
    expect(getLanguage('ruby')).toBe(DEFAULT_LANGUAGE);
  });

  it('falls back to the default when nothing is set yet', () => {
    expect(getLanguage(undefined)).toBe(DEFAULT_LANGUAGE);
    expect(getLanguage(null)).toBe(DEFAULT_LANGUAGE);
  });
});

describe('LANGUAGES registry', () => {
  it('includes the default language', () => {
    expect(LANGUAGES[DEFAULT_LANGUAGE]).toBeDefined();
  });

  it('gives every language a label, an editor extension factory, and a starter template', () => {
    for (const [id, lang] of Object.entries(LANGUAGES)) {
      expect(typeof lang.label, id).toBe('string');
      expect(typeof lang.cm, id).toBe('function');
      expect(lang.template.length, id).toBeGreaterThan(0);
    }
  });
});
