import React, { useEffect, useRef, useState } from 'react';
import Peer from 'peerjs';
import {
  OPEN_TIMEOUT_MS,
  CALL_TIMEOUT_MS,
  explainMediaError,
  explainPeerError,
  statusFromIceState,
  describeStatus
} from './voiceStatus.js';

/**
 * Adds voice (and optional video) presence to a room.
 *
 * Signaling problem: two browsers can't establish a direct WebRTC
 * connection without first exchanging connection metadata (SDP offers/
 * answers, ICE candidates) through *some* server. PeerJS's public cloud
 * broker handles that exchange for us — after that handshake, audio/
 * video flows directly peer-to-peer, not through any of our servers.
 *
 * Discovery problem: peers need to learn each other's PeerJS IDs. We
 * reuse the Yjs awareness channel that's already broadcasting cursor
 * presence — each client just adds its peerId as another awareness
 * field once its Peer connection opens.
 *
 * Note the two different "who's here" signals: the name chips come from
 * awareness (they show who has joined voice), while the dot on each chip
 * shows whether *audio* to that person actually connected.
 */
export default function VoicePanel({ awareness, user, httpUrl, authSession }) {
  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [videoOn, setVideoOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [participants, setParticipants] = useState([]); // [{peerId, name, color}]
  const [callStatus, setCallStatus] = useState({}); // remotePeerId -> connecting|connected|reconnecting|failed
  const [voiceError, setVoiceError] = useState('');
  const [audioBlocked, setAudioBlocked] = useState(false);

  const peerRef = useRef(null);
  const localStreamRef = useRef(null);
  const connectionsRef = useRef(new Map()); // remotePeerId -> MediaConnection
  const audioElsRef = useRef(new Map()); // remotePeerId -> <audio>/<video> element
  const videoContainerRef = useRef(null);
  const timersRef = useRef(new Set());

  // setTimeout that leaveVoice() can cancel, so a timer from a session the
  // person already left can't fire later and show a stale error.
  const later = (fn, ms) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
    return id;
  };

  const setStatusFor = (peerId, status) =>
    setCallStatus((s) => (s[peerId] === status ? s : { ...s, [peerId]: status }));

  const attachStream = (peerId, stream) => {
    let el = audioElsRef.current.get(peerId);
    if (!el) {
      el = document.createElement(stream.getVideoTracks().length ? 'video' : 'audio');
      el.autoplay = true;
      el.playsInline = true;
      el.style.width = '120px';
      el.style.borderRadius = '6px';
      audioElsRef.current.set(peerId, el);
      videoContainerRef.current?.appendChild(el);
    }
    el.srcObject = stream;
    // `autoplay` usually works because the person just clicked "Join
    // voice", but some browsers (notably iOS Safari) refuse unless play()
    // runs inside a tap -- so ask explicitly, and offer a button if blocked.
    // Only NotAllowedError means "blocked"; a play() interrupted by a new
    // stream arriving (AbortError) is harmless.
    const started = el.play();
    if (started && started.catch) {
      started.catch((err) => {
        if (err && err.name === 'NotAllowedError') setAudioBlocked(true);
      });
    }
  };

  const enableAudio = () => {
    audioElsRef.current.forEach((el) => {
      const p = el.play();
      if (p && p.catch) p.catch(() => {});
    });
    setAudioBlocked(false);
  };

  // Shared by outgoing and incoming calls: track whether audio really
  // connected, so a dead link is visible instead of looking like silence.
  const trackCall = (call, peerId) => {
    setStatusFor(peerId, 'connecting');
    later(() => {
      setCallStatus((s) => (s[peerId] === 'connected' ? s : { ...s, [peerId]: 'failed' }));
    }, CALL_TIMEOUT_MS);

    call.on('stream', (remoteStream) => {
      setStatusFor(peerId, 'connected');
      attachStream(peerId, remoteStream);
    });
    call.on('close', () => connectionsRef.current.delete(peerId));
    call.on('error', () => setStatusFor(peerId, 'failed'));

    const pc = call.peerConnection;
    if (pc && pc.addEventListener) {
      pc.addEventListener('iceconnectionstatechange', () => {
        setStatusFor(peerId, statusFromIceState(pc.iceConnectionState));
      });
    }
  };

  const callPeer = (remotePeerId) => {
    if (!peerRef.current || !localStreamRef.current) return;
    if (connectionsRef.current.has(remotePeerId)) return;
    const call = peerRef.current.call(remotePeerId, localStreamRef.current);
    if (!call) return; // PeerJS returns nothing if the peer is already shut down
    connectionsRef.current.set(remotePeerId, call);
    trackCall(call, remotePeerId);
  };

  const failJoin = (message) => {
    leaveVoice();
    setVoiceError(message);
  };

  const joinVoice = async () => {
    if (joining || joined) return;
    setVoiceError('');
    setJoining(true);

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
      setJoining(false);
      setVoiceError(explainMediaError(err));
      return;
    }
    localStreamRef.current = stream;

    // Ask our server for a dedicated TURN relay (Metered). PeerJS already
    // ships shared fallback relays, but those are best-effort and use
    // port 3478; a relay we control also offers 443/TCP, which strict
    // firewalls usually allow. If it isn't configured or the request
    // fails, passing no config keeps PeerJS's defaults -- voice never
    // breaks because of this.
    let iceConfig;
    try {
      const res = await fetch(
        `${httpUrl}/turn-credentials?token=${encodeURIComponent(authSession.access_token)}`
      );
      if (res.ok) {
        const { iceServers } = await res.json();
        if (Array.isArray(iceServers) && iceServers.length > 0) iceConfig = { iceServers };
      }
    } catch {
      /* fall back to PeerJS defaults */
    }

    const peer = new Peer(undefined, iceConfig ? { config: iceConfig } : undefined);
    peerRef.current = peer;

    // The panel only switches to its controls once PeerJS's signaling
    // service answers. Without a deadline, a slow or unreachable service
    // leaves the microphone live and the button looking dead.
    later(() => {
      if (peerRef.current === peer && !peer.open) {
        failJoin("Couldn't reach the voice service. Check your connection and try again.");
      }
    }, OPEN_TIMEOUT_MS);

    peer.on('open', (id) => {
      awareness.setLocalStateField('peerId', id);
      setJoining(false);
      setJoined(true);
    });

    peer.on('error', (err) => {
      const message = explainPeerError(err);
      if (!message) return;
      if (peerRef.current === peer && !peer.open) failJoin(message);
      else setVoiceError(message);
    });

    // Someone is calling us — answer with our stream so it's a two-way link
    peer.on('call', (call) => {
      call.answer(localStreamRef.current);
      connectionsRef.current.set(call.peer, call);
      trackCall(call, call.peer);
    });

    // Watch awareness for new/removed peers with a peerId
    const onAwarenessChange = () => {
      const states = Array.from(awareness.getStates().entries());
      const list = states
        .map(([, s]) => s)
        .filter((s) => s?.peerId)
        .map((s) => ({ peerId: s.peerId, name: s.user?.name, color: s.user?.color }));
      setParticipants(list);

      const myId = peer.id;
      list.forEach(({ peerId }) => {
        if (peerId === myId) return;
        // Deterministic rule so only one side initiates the call
        if (myId < peerId) callPeer(peerId);
      });

      // Clean up connections/media elements for peers who left
      const currentIds = new Set(list.map((p) => p.peerId));
      for (const [id, conn] of connectionsRef.current) {
        if (!currentIds.has(id)) {
          conn.close();
          connectionsRef.current.delete(id);
          audioElsRef.current.get(id)?.remove();
          audioElsRef.current.delete(id);
        }
      }
    };
    awareness.on('change', onAwarenessChange);

    peerRef.current._cleanupAwareness = () => awareness.off('change', onAwarenessChange);
  };

  const leaveVoice = () => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current.clear();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    connectionsRef.current.forEach((c) => c.close());
    connectionsRef.current.clear();
    audioElsRef.current.forEach((el) => el.remove());
    audioElsRef.current.clear();
    peerRef.current?._cleanupAwareness?.();
    peerRef.current?.destroy();
    peerRef.current = null;
    awareness.setLocalStateField('peerId', null);
    setJoined(false);
    setJoining(false);
    setParticipants([]);
    setCallStatus({});
    setAudioBlocked(false);
    setVoiceError('');
  };

  const toggleMute = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (track) {
      track.enabled = muted; // if currently muted, enable it
      setMuted(!muted);
    }
  };

  const toggleVideo = async () => {
    if (!localStreamRef.current) return;
    if (!videoOn) {
      const camStream = await navigator.mediaDevices.getUserMedia({ video: true });
      const track = camStream.getVideoTracks()[0];
      localStreamRef.current.addTrack(track);
      // Renegotiate: re-call existing peers with the updated stream
      connectionsRef.current.forEach((call, peerId) => {
        call.close();
        connectionsRef.current.delete(peerId);
        callPeer(peerId);
      });
      setVideoOn(true);
    } else {
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.stop();
        localStreamRef.current.removeTrack(t);
      });
      setVideoOn(false);
    }
  };

  useEffect(() => () => leaveVoice(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="voice-panel">
      {!joined ? (
        <button className="voice-join-btn" onClick={joinVoice} disabled={joining}>
          {joining ? '🎙 Connecting…' : '🎙 Join voice'}
        </button>
      ) : (
        <div className="voice-controls">
          <button onClick={toggleMute}>{muted ? '🔇 Unmute' : '🎙 Mute'}</button>
          <button onClick={toggleVideo}>{videoOn ? '📹 Camera off' : '📷 Camera on'}</button>
          <button onClick={leaveVoice} className="voice-leave-btn">Leave</button>
          {audioBlocked && (
            <button onClick={enableAudio} className="voice-audio-btn">
              🔈 Tap to enable audio
            </button>
          )}
          <div className="voice-participants">
            {participants.map((p) => {
              const isMe = p.peerId === peerRef.current?.id;
              const status = isMe ? null : callStatus[p.peerId] || 'connecting';
              return (
                <span
                  key={p.peerId}
                  className="voice-chip"
                  style={{ backgroundColor: p.color }}
                  title={describeStatus(status)}
                >
                  {status && <span className={`voice-dot voice-dot--${status}`} />}
                  {p.name}
                </span>
              );
            })}
          </div>
        </div>
      )}
      {voiceError && (
        <span className="voice-error" role="alert">
          {voiceError}
        </span>
      )}
      <div ref={videoContainerRef} className="voice-media-tiles" />
    </div>
  );
}
