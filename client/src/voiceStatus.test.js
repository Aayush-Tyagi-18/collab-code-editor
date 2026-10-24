import { describe, it, expect } from 'vitest';
import {
  explainMediaError,
  explainPeerError,
  statusFromIceState,
  describeStatus
} from './voiceStatus.js';

describe('explainMediaError', () => {
  it('explains a blocked microphone permission', () => {
    expect(explainMediaError({ name: 'NotAllowedError' })).toMatch(/blocked/i);
    expect(explainMediaError({ name: 'SecurityError' })).toMatch(/blocked/i);
  });
  it('explains a missing microphone', () => {
    expect(explainMediaError({ name: 'NotFoundError' })).toMatch(/no microphone/i);
  });
  it('explains a microphone that another app is using', () => {
    expect(explainMediaError({ name: 'NotReadableError' })).toMatch(/another app/i);
  });
  it('has a generic fallback, even for odd input', () => {
    expect(explainMediaError({ name: 'WeirdError' })).toMatch(/could not start/i);
    expect(explainMediaError(undefined)).toMatch(/could not start/i);
  });
});

describe('explainPeerError', () => {
  it('stays quiet when the other person simply left', () => {
    expect(explainPeerError({ type: 'peer-unavailable' })).toBeNull();
  });
  it('reports loss of the signaling service', () => {
    for (const type of ['network', 'server-error', 'socket-error', 'socket-closed']) {
      expect(explainPeerError({ type })).toMatch(/lost contact/i);
    }
  });
  it('reports unsupported browsers', () => {
    expect(explainPeerError({ type: 'browser-incompatible' })).toMatch(/doesn't support/i);
  });
  it('includes the error type in the generic message so it can be reported', () => {
    expect(explainPeerError({ type: 'webrtc' })).toMatch(/\(webrtc\)/);
    expect(explainPeerError({})).toMatch(/voice problem/i);
  });
});

describe('statusFromIceState', () => {
  it('maps connected states', () => {
    expect(statusFromIceState('connected')).toBe('connected');
    expect(statusFromIceState('completed')).toBe('connected');
  });
  it('maps failure and temporary drops separately', () => {
    expect(statusFromIceState('failed')).toBe('failed');
    expect(statusFromIceState('disconnected')).toBe('reconnecting');
  });
  it('treats new/checking/unknown as still connecting', () => {
    expect(statusFromIceState('new')).toBe('connecting');
    expect(statusFromIceState('checking')).toBe('connecting');
    expect(statusFromIceState('???')).toBe('connecting');
  });
});

describe('describeStatus', () => {
  it('labels yourself', () => expect(describeStatus(null)).toBe('You'));
  it('gives a distinct, specific message per state', () => {
    const msgs = ['connecting', 'connected', 'reconnecting', 'failed'].map(describeStatus);
    expect(new Set(msgs).size).toBe(4);
    expect(describeStatus('failed')).toMatch(/firewall/i);
  });
});
