import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import { renderHook, act, cleanup } from '@testing-library/react';
import { useProject } from './useProject.js';
import { createFile, deleteFile, listFiles } from './projectFiles.js';

afterEach(cleanup);

const setup = (synced = true, doc = new Y.Doc()) => ({
  doc,
  ...renderHook(({ s }) => useProject(doc, s), { initialProps: { s: synced } })
});

describe('useProject', () => {
  it('starts a new room with one starter file, open', () => {
    const { result } = setup();
    expect(result.current.files.map((f) => f.name)).toEqual(['main.js']);
    expect(result.current.active.name).toBe('main.js');
  });

  it('waits for the first sync before deciding the room has no files', () => {
    const { result, rerender, doc } = setup(false);
    expect(result.current.files).toEqual([]);
    expect(result.current.active).toBeNull();
    expect(doc.getMap('files').size).toBe(0);
    rerender({ s: true });
    expect(result.current.files.map((f) => f.name)).toEqual(['main.js']);
  });

  it('does not overwrite files that arrived from the server during sync', () => {
    const doc = new Y.Doc();
    createFile(doc, 'from_server.py'); // pretend the server already had a project
    const { result } = setup(true, doc);
    expect(result.current.files.map((f) => f.name)).toEqual(['from_server.py']);
  });

  it('creating a file opens it', () => {
    const { result } = setup();
    let res;
    act(() => {
      res = result.current.create('helpers.py');
    });
    expect(res.ok).toBe(true);
    expect(result.current.active.name).toBe('helpers.py');
    expect(result.current.files).toHaveLength(2);
  });

  it('a refused create changes nothing and says why', () => {
    const { result } = setup();
    let res;
    act(() => {
      res = result.current.create('main.js');
    });
    expect(res.ok).toBe(false);
    expect(result.current.files).toHaveLength(1);
  });

  it('selecting switches the open file', () => {
    const { result } = setup();
    act(() => void result.current.create('b.py'));
    act(() => result.current.select(result.current.files[0].id));
    expect(result.current.active.name).toBe('main.js');
  });

  it('keeps the same Y.Text for the open file, so the editor is not rebuilt on every keystroke', () => {
    const { result } = setup();
    const before = result.current.active.text;
    act(() => {
      before.insert(0, 'typing');
    });
    expect(result.current.active.text).toBe(before);
  });

  it('shows a rename made by someone else', () => {
    const { result, doc } = setup();
    act(() => void result.current.create('old.py'));
    const id = result.current.active.id;
    act(() => {
      doc.getMap('files').get(id).set('name', 'renamed.py');
    });
    expect(result.current.files.map((f) => f.name)).toContain('renamed.py');
  });

  it('deleting the open file falls back to another one', () => {
    const { result } = setup();
    act(() => void result.current.create('gone.py'));
    const id = result.current.active.id;
    act(() => void result.current.remove(id));
    expect(result.current.active.name).toBe('main.js');
  });

  it('when someone else deletes the file you have open, you are told and moved to another', () => {
    const { result, doc } = setup();
    act(() => void result.current.create('mine.py'));
    const id = result.current.active.id;
    act(() => {
      deleteFile(doc, id);
    });
    expect(result.current.active.name).toBe('main.js');
    expect(result.current.notice).toMatch(/deleted/i);
    act(() => result.current.select(result.current.files[0].id));
    expect(result.current.notice).toBe('');
  });

  it('refuses to delete the last file', () => {
    const { result } = setup();
    let res;
    act(() => {
      res = result.current.remove(result.current.files[0].id);
    });
    expect(res.ok).toBe(false);
    expect(result.current.files).toHaveLength(1);
  });

  it('stops following the document when the room is left', () => {
    const { unmount, doc } = setup();
    unmount();
    expect(() => createFile(doc, 'after.py')).not.toThrow();
    expect(listFiles(doc).length).toBe(2);
  });
});
