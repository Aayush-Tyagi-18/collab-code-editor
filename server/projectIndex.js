// "Your projects": for each account, the codes of the projects it belongs to,
// newest first. It lives in the same key-value storage as the room settings
// (a pseudo-document named "@user:<id>"; the "@" can never clash with a room
// code), so it needs no new tables and works with LevelDB and Postgres alike.
//
// The index is only a convenience for listing. Whether someone may open a
// project is always decided from the project's own settings.

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_PER_USER = 200;

const isId = (v) => typeof v === 'string' && ID_RE.test(v);

function createProjectIndex({ ldb }) {
  const chains = new Map(); // userId -> promise of the latest change, so changes happen one at a time
  const docName = (id) => `@user:${id}`;

  async function read(userId) {
    try {
      const raw = await ldb.getMeta(docName(userId), 'projects');
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter(isId).slice(0, MAX_PER_USER) : [];
    } catch {
      return [];
    }
  }

  // Read, change, write: two changes for one person at the same moment must not overwrite each other.
  function serial(userId, fn) {
    const run = (chains.get(userId) || Promise.resolve()).then(fn);
    chains.set(userId, run.catch(() => {}));
    return run;
  }

  return {
    async add(userId, room) {
      if (!isId(userId) || !isId(room)) return;
      await serial(userId, async () => {
        const list = await read(userId);
        if (list.includes(room)) return;
        list.unshift(room);
        await ldb.setMeta(docName(userId), 'projects', JSON.stringify(list.slice(0, MAX_PER_USER)));
      });
    },

    async remove(userId, room) {
      if (!isId(userId) || !isId(room)) return;
      await serial(userId, async () => {
        const list = await read(userId);
        if (!list.includes(room)) return;
        await ldb.setMeta(docName(userId), 'projects', JSON.stringify(list.filter((c) => c !== room)));
      });
    },

    async list(userId) {
      if (!isId(userId)) return [];
      return serial(userId, () => read(userId));
    }
  };
}

module.exports = { createProjectIndex };
