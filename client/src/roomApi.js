// Thin wrappers around the server's room endpoints. Every call returns
// { ok, status, data } and never throws: a network failure comes back as
// status 0, so callers deal with one shape instead of try/catch plus codes.
//
// ctx = { baseUrl, token }

export async function request({ baseUrl, token }, method, path, body) {
  try {
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* response had no JSON body */
    }
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

const code = (room) => encodeURIComponent(room);

// kind: 'code' (default), 'study' or 'project'. extra: for a project, { name, ownerName }.
export const createRoom = (ctx, kind = 'code', extra = {}) => request(ctx, 'POST', '/rooms', { kind, ...extra });

// The projects this account belongs to: { projects: [{ room, name, role, memberCount }] }
export const listProjects = (ctx) => request(ctx, 'GET', '/projects');

// Project roles (owner only): role is 'editor' or 'viewer'.
export const setMemberRole = (ctx, room, userId, role) =>
  request(ctx, 'POST', `/rooms/${code(room)}/members/${encodeURIComponent(userId)}/role`, { role });
export const removeMember = (ctx, room, userId) =>
  request(ctx, 'POST', `/rooms/${code(room)}/members/${encodeURIComponent(userId)}/remove`);
export const unblockMember = (ctx, room, userId) =>
  request(ctx, 'POST', `/rooms/${code(room)}/members/${encodeURIComponent(userId)}/unblock`);
export const joinRoom = (ctx, room, name) => request(ctx, 'POST', `/rooms/${code(room)}/join`, { name });
export const getAccess = (ctx, room) => request(ctx, 'GET', `/rooms/${code(room)}/access`);
export const getRoomState = (ctx, room) => request(ctx, 'GET', `/rooms/${code(room)}/state`);
export const updateSettings = (ctx, room, settings) =>
  request(ctx, 'POST', `/rooms/${code(room)}/settings`, settings);
export const decideRequest = (ctx, room, userId, decision) =>
  request(ctx, 'POST', `/rooms/${code(room)}/requests/${encodeURIComponent(userId)}/${decision}`);

// A message a person can act on, for a failed call.
export function describeFailure(res, fallback = 'Something went wrong. Please try again.') {
  if (res.status === 0) return "Couldn't reach the server. Check your connection and try again.";
  if (res.status === 401) return 'Your session expired. Please sign in again.';
  return (res.data && res.data.error) || fallback;
}
