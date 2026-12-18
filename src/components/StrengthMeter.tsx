import { estimateStrength } from '../lib/password';

export function StrengthMeter({ password }: { password: string }) {
  const s = estimateStrength(password);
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
