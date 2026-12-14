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
      expect(typeof lang.template, id).toBe('string');
      // The notes in a study room start blank on purpose; programming languages start with a hello-world.
      if (id !== 'notes' && id !== 'brief') expect(lang.template.length, id).toBeGreaterThan(0);
    }
  });

  it('has a brief mode for a project\'s front page: wrapped lines, blank to start', () => {
    expect(LANGUAGES.brief.template).toBe('');
    expect(getLanguage('brief')).toBe('brief');
    expect(Array.isArray(LANGUAGES.brief.cm())).toBe(true);
  });

  it('has a notes mode for study rooms, which wraps lines and is not a programming language', () => {
    expect(LANGUAGES.notes.label).toBe('Notes');
    expect(LANGUAGES.notes.template).toBe('');
    expect(getLanguage('notes')).toBe('notes');
    expect(Array.isArray(LANGUAGES.notes.cm())).toBe(true);
  });
});
