import { useEffect, useRef, useState } from 'react';

const LENGTH = 700;

/** A number out of 100 that counts up while its ring fills. */
export function ScoreRing({ value }: { value: number }) {
  const [shown, setShown] = useState(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? value : 0));
  const current = useRef(shown);
  useEffect(() => {
    const from = current.current;
    if (from === value) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, now - start) / LENGTH);
      current.current = Math.round(from + (value - from) * (1 - (1 - t) ** 3));
      setShown(current.current);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <div className="ring" role="img" aria-label={`${value} out of 100`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="43" className="ring__track" />
        <circle cx="50" cy="50" r="43" className="ring__value" pathLength={100} strokeDasharray={`${shown} 100`} />
      </svg>
      <strong className="score__number">{shown}</strong>
    </div>
  );
}
