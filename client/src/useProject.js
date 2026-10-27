import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { FILES_KEY, ensureProject, listFiles, createFile, renameFile, deleteFile } from './projectFiles.js';

// Follows a room's project (its files) and offers the actions on it.
// `synced` must be true once the first sync with the server has finished:
// only then is it safe to decide that a room has no files yet.
export function useProject(ydoc, synced) {
  const [tick, setTick] = useState(0);
  const [activeId, setActiveId] = useState(null);
  const [notice, setNotice] = useState('');

  // Re-read the file list when files are added, removed or renamed, but not
  // on every keystroke inside a file (those events target the file's Y.Text).
  useEffect(() => {
    const files = ydoc.getMap(FILES_KEY);
    const onChange = (events) => {
      if (events.some((e) => !(e.target instanceof Y.Text))) setTick((t) => t + 1);
    };
    files.observeDeep(onChange);
    setTick((t) => t + 1);
    return () => files.unobserveDeep(onChange);
  }, [ydoc]);

  useEffect(() => {
    if (synced) ensureProject(ydoc);
  }, [ydoc, synced]);

  const files = useMemo(() => listFiles(ydoc), [ydoc, tick]);
  const active = files.find((f) => f.id === activeId) || files[0] || null;

  // The file you had open was deleted by someone else: say so, then fall back
  // to the first file instead of leaving the editor pointing at nothing.
  useEffect(() => {
    if (activeId && files.length > 0 && !files.some((f) => f.id === activeId)) {
      setNotice('The file you had open was deleted by someone else.');
      setActiveId(null);
    }
  }, [files, activeId]);

  const select = useCallback((id) => {
    setNotice('');
    setActiveId(id);
  }, []);

  const create = useCallback(
    (name) => {
      const res = createFile(ydoc, name);
      if (res.ok) select(res.id);
      return res;
    },
    [ydoc, select]
  );
  const rename = useCallback((id, name) => renameFile(ydoc, id, name), [ydoc]);
  const remove = useCallback(
    (id) => {
      const res = deleteFile(ydoc, id);
      if (res.ok && id === activeId) setActiveId(null);
      return res;
    },
    [ydoc, activeId]
  );

  return { files, active, notice, select, create, rename, remove };
}
