import { useState } from 'react';
import lock from '../scenes/lock.webp';
import orb from '../scenes/orb.webp';

const SCENES = { lock, orb };

/**
 * A 3D scene that was rendered ahead of time (see motion/). It is an animated picture rather than a video,
 * because iPhones don't start videos in Low Power Mode. Purely decoration: it is left out for people who
 * turned motion off, and when it can't load.
 */
export function Scene({ name }: { name: keyof typeof SCENES }) {
  const [show, setShow] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  return show ? <img className={`scene scene--${name}`} src={SCENES[name]} alt="" draggable={false} onError={() => setShow(false)} /> : null;
}
