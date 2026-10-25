import React, { useEffect, useRef, useState } from 'react';
import { inviteUrl } from './invite.js';

// Copies a link that takes whoever opens it straight to this room's join step.
export default function InviteButton({ room }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    const url = inviteUrl(window.location.origin, room);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // No clipboard access (an insecure page, or the browser said no):
      // show the link so it can still be copied by hand.
      window.prompt('Copy this invite link:', url);
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button className="invite-btn" onClick={copy} title="Copy a link that joins this room">
      {copied ? '✓ Link copied' : '🔗 Invite'}
    </button>
  );
}
