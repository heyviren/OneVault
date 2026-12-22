import { useState } from 'react';
import { copySecret } from '../lib/clipboard';
import { useToast } from './Toast';
import { Copy, Eye, EyeOff, External } from './Icons';

interface Props {
  label: string;
  /** Used for the copy button and toast when the visible label changes. */
  copyLabel?: string;
  value: string;
  secret?: boolean;
  /** Shown in the clear, but still wiped from the clipboard. */
  sensitive?: boolean;
  mono?: boolean;
  href?: string | null;
  clipboardClearSeconds: number;
  format?: (v: string) => string;
}

export function Field({ label, copyLabel = label, value, secret, sensitive = secret, mono, href, clipboardClearSeconds, format }: Props) {
  const [revealed, setRevealed] = useState(false);
  const toast = useToast();
  if (!value) return null;

  const copy = async () => {
    try {
      await copySecret(value, sensitive ? clipboardClearSeconds : 0);
      toast.show(sensitive && clipboardClearSeconds > 0 ? `${copyLabel} copied · clears in ${clipboardClearSeconds}s` : `${copyLabel} copied`);
    } catch {
      toast.show('Clipboard access was blocked');
    }
  };

  const shown = secret && !revealed ? '•'.repeat(Math.min(value.length, 16)) : format ? format(value) : value;

  return (
    <div className="kv">
      <div className="kv__label">{label}</div>
      <div className="kv__row">
        <div className={`kv__value ${mono || secret ? 'mono' : ''}`}>{shown}</div>
        <div className="kv__actions">
          {secret && (
            <button className="icon-btn" onClick={() => setRevealed(!revealed)} aria-label={revealed ? `Hide ${label}` : `Reveal ${label}`} title={revealed ? 'Hide' : 'Reveal'}>
              {revealed ? <EyeOff /> : <Eye />}
            </button>
          )}
          {href && (
            <a className="icon-btn" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label}`} title="Open">
              <External />
            </a>
          )}
          <button className="icon-btn" onClick={copy} aria-label={`Copy ${copyLabel}`} title="Copy"><Copy /></button>
        </div>
      </div>
    </div>
  );
}
