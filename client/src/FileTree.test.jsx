import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import FileTree from './FileTree.jsx';
import { MAX_FILES } from './projectFiles.js';

afterEach(cleanup);

const files = [
  { id: 'a', name: 'main.js', language: 'javascript' },
  { id: 'b', name: 'helpers.py', language: 'python' }
];
const ok = { ok: true };
function setup(props = {}) {
  const h = {
    onSelect: vi.fn(),
    onCreate: vi.fn(() => ok),
    onRename: vi.fn(() => ok),
    onDelete: vi.fn(() => ok)
  };
  render(<FileTree files={files} activeId="a" {...h} {...props} />);
  return h;
}
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('FileTree', () => {
  it('lists the files and marks the open one', () => {
    setup();
    expect(screen.getByText('main.js')).toBeTruthy();
    expect(screen.getByText('helpers.py')).toBeTruthy();
    expect(screen.getByText('main.js').closest('button').getAttribute('aria-current')).toBe('true');
    expect(screen.getByText('helpers.py').closest('button').getAttribute('aria-current')).toBeNull();
  });

  it('clicking a file opens it', () => {
    const h = setup();
    fireEvent.click(screen.getByText('helpers.py'));
    expect(h.onSelect).toHaveBeenCalledWith('b');
  });

  it('creates a file with the chosen type when no extension is typed', () => {
    const h = setup();
    fireEvent.click(screen.getByLabelText('New file'));
    type('File name', 'utils');
    fireEvent.click(screen.getByLabelText('Create file'));
    expect(h.onCreate).toHaveBeenCalledWith('utils.py');
    expect(screen.queryByLabelText('File name')).toBeNull(); // form closes on success
  });

  it('uses .js when that type is picked, and keeps an extension the person typed', () => {
    const h = setup();
    fireEvent.click(screen.getByLabelText('New file'));
    fireEvent.change(screen.getByLabelText('File type'), { target: { value: 'js' } });
    type('File name', 'tool');
    fireEvent.keyDown(screen.getByLabelText('File name'), { key: 'Enter' });
    expect(h.onCreate).toHaveBeenLastCalledWith('tool.js');
    fireEvent.click(screen.getByLabelText('New file'));
    type('File name', 'explicit.py');
    fireEvent.keyDown(screen.getByLabelText('File name'), { key: 'Enter' });
    expect(h.onCreate).toHaveBeenLastCalledWith('explicit.py');
  });

  it('shows why a name was refused and keeps the form open', () => {
    const h = setup({});
    h.onCreate.mockReturnValue({ ok: false, error: 'A file with that name already exists.' });
    fireEvent.click(screen.getByLabelText('New file'));
    type('File name', 'main.js');
    fireEvent.click(screen.getByLabelText('Create file'));
    expect(screen.getByRole('alert').textContent).toMatch(/already exists/);
    expect(screen.getByLabelText('File name')).toBeTruthy();
    type('File name', 'other'); // typing again clears the message
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Escape cancels adding', () => {
    const h = setup();
    fireEvent.click(screen.getByLabelText('New file'));
    fireEvent.keyDown(screen.getByLabelText('File name'), { key: 'Escape' });
    expect(screen.queryByLabelText('File name')).toBeNull();
    expect(h.onCreate).not.toHaveBeenCalled();
  });

  it('renames in place, starting from the current name', () => {
    const h = setup();
    fireEvent.click(screen.getByLabelText('Rename helpers.py'));
    const input = screen.getByLabelText('New file name');
    expect(input.value).toBe('helpers.py');
    type('New file name', 'tools.py');
    fireEvent.click(screen.getByLabelText('Save name'));
    expect(h.onRename).toHaveBeenCalledWith('b', 'tools.py');
  });

  it('asks before deleting, and only deletes on confirmation', () => {
    const h = setup();
    fireEvent.click(screen.getByLabelText('Delete helpers.py'));
    expect(h.onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog').textContent).toMatch(/Delete helpers.py\?/);
    fireEvent.click(screen.getByText('Keep'));
    expect(h.onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('Delete helpers.py'));
    fireEvent.click(screen.getByText('Delete'));
    expect(h.onDelete).toHaveBeenCalledWith('b');
  });

  it('shows the reason when a delete is refused (the last file)', () => {
    const h = setup();
    h.onDelete.mockReturnValue({ ok: false, error: "A project needs at least one file, so the last one can't be deleted." });
    fireEvent.click(screen.getByLabelText('Delete main.js'));
    fireEvent.click(screen.getByText('Delete'));
    expect(screen.getByRole('alert').textContent).toMatch(/at least one/);
  });

  it('shows who else is in each file', () => {
    setup({ presence: { b: [{ name: 'Sam', color: '#0f0' }, { name: 'Alex', color: '#f00' }] } });
    expect(screen.getByTitle('Sam is here')).toBeTruthy();
    expect(screen.getByTitle('Alex is here')).toBeTruthy();
    expect(screen.getByText('main.js').closest('button').querySelector('.ft-dot')).toBeNull();
  });

  it('shows a notice, such as the open file having been deleted', () => {
    setup({ notice: 'The file you had open was deleted by someone else.' });
    expect(screen.getByRole('alert').textContent).toMatch(/deleted by someone else/);
  });

  it('disables adding at the file limit', () => {
    const many = Array.from({ length: MAX_FILES }, (_, i) => ({ id: `i${i}`, name: `f${i}.py`, language: 'python' }));
    setup({ files: many });
    expect(screen.getByLabelText('New file').disabled).toBe(true);
  });
});
