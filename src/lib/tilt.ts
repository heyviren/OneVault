// Cards lean toward the pointer, or toward the finger while it presses, as if they were real objects.
// Only the card being touched is ever moved, and at most once per frame. The movement itself is in styles.css,
// which leaves it out for people who turned motion off.

const CARDS = '.widget, .setup, .orb, .create__button';
const MAX = 9; // degrees

export function installTilt(): () => void {
  let card: HTMLElement | null = null;
  let frame = 0;
  let x = 0;
  let y = 0;

  const release = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    card?.removeAttribute('data-tilt');
    card = null;
  };
  const draw = () => {
    frame = 0;
    if (!card?.isConnected) return release();
    const { offsetWidth: w, offsetHeight: h } = card;
    const box = card.getBoundingClientRect();
    // Measured from the centre, which leaning does not move much, so the card can't chase its own edge.
    const dx = Math.max(-1, Math.min(1, (x - (box.left + box.width / 2)) / (w / 2)));
    const dy = Math.max(-1, Math.min(1, (y - (box.top + box.height / 2)) / (h / 2)));
    const lean = Math.min(MAX, 1400 / w); // a wide card moves as far at its edge as a small one
    card.style.setProperty('--tilt-x', `${(-dy * lean).toFixed(2)}deg`);
    card.style.setProperty('--tilt-y', `${(dx * lean).toFixed(2)}deg`);
    card.style.setProperty('--shine-x', `${(50 + dx * 50).toFixed(1)}%`);
    card.style.setProperty('--shine-y', `${(50 + dy * 50).toFixed(1)}%`);
    card.setAttribute('data-tilt', '');
  };
  const follow = (e: PointerEvent) => {
    if (e.type === 'pointermove' && e.pointerType !== 'mouse') return; // a moving finger is scrolling
    const next = e.target instanceof Element ? e.target.closest<HTMLElement>(CARDS) : null;
    if (next !== card) release();
    if (!next || next.closest('.widgets--editing')) return;
    card = next;
    ({ clientX: x, clientY: y } = e);
    frame ||= requestAnimationFrame(draw);
  };
  const lift = (e: PointerEvent) => { if (e.pointerType !== 'mouse') release(); };

  const passive = { passive: true };
  document.addEventListener('pointermove', follow, passive);
  document.addEventListener('pointerdown', follow, passive);
  document.addEventListener('pointerup', lift, passive);
  document.addEventListener('pointercancel', release, passive);
  document.documentElement.addEventListener('pointerleave', release, passive);
  return () => {
    release();
    document.removeEventListener('pointermove', follow);
    document.removeEventListener('pointerdown', follow);
    document.removeEventListener('pointerup', lift);
    document.removeEventListener('pointercancel', release);
    document.documentElement.removeEventListener('pointerleave', release);
  };
}
