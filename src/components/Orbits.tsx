/** Lights travelling on orbits around the vault dial, behind the sign-in card. Decoration only. */
const RINGS = [
  { r: 190, lights: [{ at: 20, size: 5 }, { at: 200, size: 3 }] },
  { r: 285, lights: [{ at: 130, size: 9 }, { at: 260, size: 4 }, { at: 275, size: 2.5 }] },
  { r: 390, lights: [{ at: 60, size: 6 }, { at: 320, size: 12 }] },
];

/** Sizes in styles.css are (2r + 100) / 1120. Each ring is its own picture, so the graphics chip can turn it without the browser drawing it again. */
export function Orbits() {
  return (
    <div className="orbits" aria-hidden="true">
      {RINGS.map(({ r, lights }, i) => (
        <svg key={r} className={`orbits__ring orbits__ring--${i}`} viewBox={`${-r - 50} ${-r - 50} ${2 * r + 100} ${2 * r + 100}`}>
          <defs>
            <radialGradient id={`orbit-light-${i}`}>
              <stop offset="0" className="orbits__core" />
              <stop offset="0.22" className="orbits__core" stopOpacity="0.9" />
              <stop offset="0.35" className="orbits__glow" stopOpacity="0.45" />
              <stop offset="1" className="orbits__glow" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle r={r} className="orbits__line" />
          <circle r={r} className="orbits__trail" pathLength={100} strokeDasharray="16 84" />
          {lights.map(({ at, size }) => {
            const a = (at * Math.PI) / 180;
            return <circle key={at} cx={Math.cos(a) * r} cy={Math.sin(a) * r} r={size * 4} fill={`url(#orbit-light-${i})`} />;
          })}
        </svg>
      ))}
    </div>
  );
}
