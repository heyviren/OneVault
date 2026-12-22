import { useEffect, useState } from 'react';
import {
  DEFAULT_GENERATOR, generateEmailAlias, generatePassphrase, generatePassword, generateUsername, passphraseBits, type GeneratorOptions,
} from '../lib/password';
import { copySecret } from '../lib/clipboard';
import { StrengthMeter } from './StrengthMeter';
import { useToast } from './Toast';
import { Copy, Refresh } from './Icons';

const OPTS: [keyof GeneratorOptions, string][] = [
  ['lower', 'Lowercase (a–z)'],
  ['upper', 'Uppercase (A–Z)'],
  ['digits', 'Numbers (0–9)'],
  ['symbols', 'Symbols (!@#…)'],
  ['avoidAmbiguous', 'Avoid look-alikes (I, l, 1, O, 0)'],
];

const MODES = { password: 'Password', passphrase: 'Passphrase', username: 'Username', alias: 'Email alias' };
type Mode = keyof typeof MODES;

export function GeneratorPanel({ clipboardClearSeconds, email }: { clipboardClearSeconds: number; email: string }) {
  const [opts, setOpts] = useState<GeneratorOptions>(DEFAULT_GENERATOR);
  const [mode, setMode] = useState<Mode>('password');
  const [words, setWords] = useState(7);
  const [value, setValue] = useState('');
  const toast = useToast();
  const secret = mode === 'password' || mode === 'passphrase';

  const make = () => {
    switch (mode) {
      case 'password': return generatePassword(opts);
      case 'passphrase': return generatePassphrase(words);
      case 'username': return generateUsername();
      case 'alias': return generateEmailAlias(email);
    }
  };
  useEffect(() => setValue(make()), [mode, words, opts]);

  const copy = async () => {
    try {
      await copySecret(value, secret ? clipboardClearSeconds : 0);
      toast.show(`${MODES[mode]} copied`);
    } catch {
      toast.show('Clipboard access was blocked');
    }
  };

  const noneSelected = mode === 'password' && !opts.lower && !opts.upper && !opts.digits && !opts.symbols;

  return (
    <div className="page__inner">
      <h1>Generator</h1>
      <p className="muted">Everything is generated on this device with a cryptographically secure random source.</p>

      <div className="panel stack">
        <div className="segments" role="group" aria-label="What to generate">
          {(Object.keys(MODES) as Mode[]).map((m) => (
            <button key={m} className={mode === m ? 'active' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}>{MODES[m]}</button>
          ))}
        </div>
        <div className="generated">
          <output className="mono">{value || 'Pick at least one character set'}</output>
          <button className="icon-btn" onClick={() => setValue(make())} aria-label="Regenerate" title="Regenerate"><Refresh /></button>
          <button className="icon-btn" onClick={copy} disabled={!value} aria-label="Copy" title="Copy"><Copy /></button>
        </div>
        {secret && <StrengthMeter password={value} bits={mode === 'passphrase' ? passphraseBits(words) : undefined} />}

        {mode === 'passphrase' && (
          <label className="field">
            <span>Words: <strong>{words}</strong></span>
            <input type="range" min={4} max={12} value={words} onChange={(e) => setWords(Number(e.target.value))} />
          </label>
        )}
        {mode === 'password' && (
          <>
            <label className="field">
              <span>Length: <strong>{opts.length}</strong></span>
              <input type="range" min={8} max={64} value={opts.length} onChange={(e) => setOpts({ ...opts, length: Number(e.target.value) })} />
            </label>
            <div className="checks">
              {OPTS.map(([k, lbl]) => (
                <label key={k} className="check">
                  <input type="checkbox" checked={opts[k] as boolean} onChange={(e) => setOpts({ ...opts, [k]: e.target.checked })} />
                  {lbl}
                </label>
              ))}
            </div>
          </>
        )}
        {mode === 'alias' && (
          <p className="muted small">
            Mail to this address still reaches your inbox with Gmail, iCloud, Outlook and most other providers, so you can tell which
            site leaked or sold it. It does not hide your real address.
          </p>
        )}
        {noneSelected && <p className="error">Select at least one character set.</p>}
      </div>
    </div>
  );
}
