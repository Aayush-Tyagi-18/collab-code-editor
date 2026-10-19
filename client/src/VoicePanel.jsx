import React, { useEffect, useRef, useState } from 'react';
import Peer from 'peerjs';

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
 */
export default function VoicePanel({ awareness, user, httpUrl, authSession }) {
  const [joined, setJoined] = useState(false);
  const [videoOn, setVideoOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [participants, setParticipants] = useState([]); // [{peerId, name, color, hasVideo}]

  const peerRef = useRef(null);
  const localStreamRef = useRef(null);
  const connectionsRef = useRef(new Map()); // remotePeerId -> MediaConnection
  const audioElsRef = useRef(new Map()); // remotePeerId -> <audio>/<video> element
  const videoContainerRef = useRef(null);

  const attachStream = (peerId, stream, isLocal = false) => {
    let el = audioElsRef.current.get(peerId);
    if (!el) {
      el = document.createElement(stream.getVideoTracks().length ? 'video' : 'audio');
      el.autoplay = true;
      el.playsInline = true;
      if (isLocal) el.muted = true; // never play back your own mic
      el.style.width = '120px';
      el.style.borderRadius = '6px';
      audioElsRef.current.set(peerId, el);
      videoContainerRef.current?.appendChild(el);
    }
    el.srcObject = stream;
  };

  const callPeer = (remotePeerId) => {
    if (!peerRef.current || !localStreamRef.current) return;
    if (connectionsRef.current.has(remotePeerId)) return;
    const call = peerRef.current.call(remotePeerId, localStreamRef.current);
    connectionsRef.current.set(remotePeerId, call);
    call.on('stream', (remoteStream) => attachStream(remotePeerId, remoteStream));
    call.on('close', () => connectionsRef.current.delete(remotePeerId));
  };

  const joinVoice = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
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

    peer.on('open', (id) => {
      awareness.setLocalStateField('peerId', id);
      setJoined(true);
    });

    // Someone is calling us — answer with our stream so it's a two-way link
    peer.on('call', (call) => {
      call.answer(localStreamRef.current);
      connectionsRef.current.set(call.peer, call);
      call.on('stream', (remoteStream) => attachStream(call.peer, remoteStream));
      call.on('close', () => connectionsRef.current.delete(call.peer));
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
    setParticipants([]);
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
        <button className="voice-join-btn" onClick={joinVoice}>
          🎙 Join voice
        </button>
      ) : (
        <div className="voice-controls">
          <button onClick={toggleMute}>{muted ? '🔇 Unmute' : '🎙 Mute'}</button>
          <button onClick={toggleVideo}>{videoOn ? '📹 Camera off' : '📷 Camera on'}</button>
          <button onClick={leaveVoice} className="voice-leave-btn">Leave</button>
          <div className="voice-participants">
            {participants.map((p) => (
              <span key={p.peerId} className="voice-chip" style={{ backgroundColor: p.color }}>
                {p.name}
              </span>
            ))}
          </div>
        </div>
      )}
      <div ref={videoContainerRef} className="voice-media-tiles" />
    </div>
  );
}
