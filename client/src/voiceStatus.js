// Pure helpers for the voice panel: turning low-level WebRTC/PeerJS
// failures into messages a person can act on, and mapping connection
// states to the status dot shown next to each participant. Kept out of
// the component so they can be unit-tested without a browser.

// How long to wait for PeerJS's signaling service before giving up on
// joining (the mic is live the whole time, so don't wait forever).
export const OPEN_TIMEOUT_MS = 12000;
// How long a call may stay "connecting" before we call it failed.
export const CALL_TIMEOUT_MS = 15000;

export function explainMediaError(err) {
  const name = err && err.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return "Microphone access was blocked. Allow it in your browser's site settings, then try again.";
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No microphone was found.';
  }
  if (name === 'NotReadableError') {
    return 'Your microphone is being used by another app.';
  }
  return 'Could not start the microphone.';
}

// Returns null for errors that aren't worth showing.
export function explainPeerError(err) {
  const type = err && err.type;
  // Raised when we try to call someone who has already left.
  if (type === 'peer-unavailable') return null;
  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
    return 'Lost contact with the voice service. Check your connection, then leave and rejoin voice.';
  }
  if (type === 'browser-incompatible') {
    return "This browser doesn't support voice calls.";
  }
  return `Voice problem${type ? ` (${type})` : ''}. Try leaving and rejoining voice.`;
}

// RTCPeerConnection.iceConnectionState -> our simpler vocabulary.
export function statusFromIceState(state) {
  switch (state) {
    case 'connected':
    case 'completed':
      return 'connected';
    case 'failed':
      return 'failed';
    case 'disconnected':
      return 'reconnecting'; // often recovers on its own
    default:
      return 'connecting'; // 'new', 'checking', anything unexpected
  }
}

export function describeStatus(status) {
  switch (status) {
    case null:
    case undefined:
      return 'You';
    case 'connected':
      return 'Audio connected';
    case 'reconnecting':
      return 'Connection unstable, reconnecting…';
    case 'failed':
      return "Couldn't connect audio. A network or firewall may be blocking direct connections.";
    default:
      return 'Connecting audio…';
  }
}
