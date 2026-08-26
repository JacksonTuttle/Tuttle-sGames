import { useState } from 'react';
import { Share2 } from 'lucide-react';
import './ShareCodeButton.css';

/** Shares (or copies, as a fallback) a multiplayer room code so it's easy to invite friends. */
export default function ShareCodeButton({ roomId, gameName, shareText }) {
  const [copied, setCopied] = useState(false);

  const handleShare = async () => {
    const text = shareText || `Join me for ${gameName} — room code ${roomId}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: gameName, text });
        return;
      } catch {
        return; // user cancelled the share sheet — nothing else to do
      }
    }
    try {
      // Copy the full message text when a custom shareText is provided,
      // otherwise just copy the bare code (room-join flow).
      await navigator.clipboard.writeText(shareText || roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // the clipboard API needs a secure context and permission; denied means
      // the code is not copied, which the unchanged button label already says
    }
  };

  return (
    <button className="share-code-btn" onClick={handleShare}>
      <Share2 size={16} />
      {copied ? 'Copied!' : 'Share code'}
    </button>
  );
}
