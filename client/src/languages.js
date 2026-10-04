import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';

// Single source of truth for supported languages. To add another one
// later: add a CodeMirror language package + an entry here, then teach
// sandbox.html how to run it.
export const DEFAULT_LANGUAGE = 'javascript';

export const LANGUAGES = {
  javascript: {
    label: 'JavaScript',
    cm: () => javascript(),
    template: "console.log('Hello, world!');\n"
  },
  python: {
    label: 'Python',
    cm: () => python(),
    template: 'print("Hello, world!")\n'
  }
};

export function getLanguage(id) {
  return LANGUAGES[id] ? id : DEFAULT_LANGUAGE;
}
