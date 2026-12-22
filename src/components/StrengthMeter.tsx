import { estimateStrength, strengthFromBits } from '../lib/password';

/** Pass `bits` when the true entropy is known, e.g. for generated passphrases. */
export function StrengthMeter({ password, bits }: { password: string; bits?: number }) {
  const s = bits === undefined ? estimateStrength(password) : strengthFromBits(bits);
  return (
    <div className="strength" data-score={s.score} aria-label={`Password strength: ${s.label}`}>
      <div className="strength__bars">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={password && i < Math.max(1, s.score) ? 'on' : ''} />
        ))}
      </div>
      <span className="strength__label">{password ? `${s.label} · ~${s.bits} bits` : ' '}</span>
    </div>
  );
}
