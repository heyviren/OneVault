import { useEffect, useState } from 'react';
import { DEFAULT_GENERATOR, generatePassword, type GeneratorOptions } from '../lib/password';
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

export function GeneratorPanel({ clipboardClearSeconds }: { clipboardClearSeconds: number }) {
  const [opts, setOpts] = useState<GeneratorOptions>(DEFAULT_GENERATOR);
  const [value, setValue] = useState('');
  const toast = useToast();

  useEffect(() => setValue(generatePassword(opts)), [opts]);

  const copy = async () => {
    try {
      await copySecret(value, clipboardClearSeconds);
      toast.show('Password copied');
    } catch {
      toast.show('Clipboard access was blocked');
    }
  };

  const noneSelected = !opts.lower && !opts.upper && !opts.digits && !opts.symbols;

  return (
    <div className="page__inner">
      <h1>Password generator</h1>
      <p className="muted">Passwords are generated locally with a cryptographically secure random source.</p>

      <div className="panel stack">
        <div className="generated">
          <output className="mono">{value || 'Pick at least one character set'}</output>
          <button className="icon-btn" onClick={() => setValue(generatePassword(opts))} aria-label="Regenerate" title="Regenerate"><Refresh /></button>
          <button className="icon-btn" onClick={copy} disabled={!value} aria-label="Copy" title="Copy"><Copy /></button>
        </div>
        <StrengthMeter password={value} />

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
        {noneSelected && <p className="error">Select at least one character set.</p>}
      </div>
    </div>
  );
}
