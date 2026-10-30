import { request } from './roomApi.js';

// ctx = { baseUrl, token }. Like roomApi, every call returns { ok, status, data }.

// { enabled, name } -- whether this server has the AI helper set up.
export const getAiStatus = (ctx) => request(ctx, 'GET', '/ai/status');

// mode: 'ask' -> { reply } ; 'edit' -> { changed, summary, before, after }
export const askAi = (ctx, room, { mode, prompt, fileId }) =>
  request(ctx, 'POST', `/rooms/${encodeURIComponent(room)}/ai`, { mode, prompt, fileId });
