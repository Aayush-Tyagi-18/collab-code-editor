import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { EditorView, placeholder } from '@codemirror/view';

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
  },
  // Not a programming language: the shared notes in a study room. No syntax
  // colouring, but lines wrap and an empty page says what it is for.
  notes: {
    label: 'Notes',
    cm: () => [
      EditorView.lineWrapping,
      placeholder('Type your notes here. Everyone in the room can edit, and Bit can quiz you from them.')
    ],
    template: ''
  },
  // A project's brief: the page that explains what the project is.
  brief: {
    label: 'Brief',
    cm: () => [
      EditorView.lineWrapping,
      placeholder('Describe the project: what you are building, the goals, and how to get started.')
    ],
    template: ''
  }
};

export function getLanguage(id) {
  return LANGUAGES[id] ? id : DEFAULT_LANGUAGE;
}
