import { useEffect, useRef, useState, type PointerEvent } from 'react';

const COLORS = { Black: '#1c1c1e', Blue: '#1769d1', Red: '#d92d20', Green: '#0a7a5c' };
const W = 1200;
const H = 1400;

interface Stroke {
  color: string;
  width: number;
  points: [number, number][];
}

/** Draw with a finger, Apple Pencil or mouse. The drawing is added to the note as an encrypted image. */
export function Sketch({ onDone, onCancel }: { onDone: (file: File) => void; onCancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(COLORS.Black);
  const current = useRef<Stroke | null>(null);

  useEffect(() => dialog.current?.showModal(), []);

  const draw = (all: Stroke[]) => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const s of all) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.beginPath();
      ctx.moveTo(...s.points[0]);
      for (const p of s.points) ctx.lineTo(...p);
      ctx.stroke();
    }
  };
  useEffect(() => draw(strokes), [strokes]);

  const at = (e: PointerEvent): [number, number] => {
    const box = canvas.current!.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * W, ((e.clientY - box.top) / box.height) * H];
  };
  const down = (e: PointerEvent) => {
    if (current.current || e.button > 0) return; // ignore a second finger or the palm
    e.currentTarget.setPointerCapture(e.pointerId);
    current.current = { color, width: e.pointerType === 'pen' ? 4 : 6, points: [at(e)] };
    draw([...strokes, current.current]);
  };
  const move = (e: PointerEvent) => {
    if (!current.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    current.current.points.push(at(e));
    draw([...strokes, current.current]);
  };
  const up = (e: PointerEvent) => {
    if (!current.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const done = current.current;
    current.current = null;
    setStrokes([...strokes, done]);
  };
  const save = () => canvas.current?.toBlob((blob) => blob && onDone(new File([blob], 'Sketch.png', { type: 'image/png' })), 'image/png');

  return (
    <dialog ref={dialog} className="sketch" onCancel={(e) => { e.preventDefault(); onCancel(); }} aria-label="Sketch">
      <div className="sketch__bar">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="btn" disabled={!strokes.length} onClick={() => setStrokes(strokes.slice(0, -1))}>Undo</button>
        <button type="button" className="btn btn--primary" disabled={!strokes.length} onClick={save}>Add</button>
      </div>
      <canvas ref={canvas} width={W} height={H} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      <div className="sketch__bar">
        {Object.entries(COLORS).map(([name, c]) => (
          <button key={name} type="button" className={`sketch__color sketch__color--${name.toLowerCase()}`} aria-label={name} aria-pressed={color === c} onClick={() => setColor(c)} />
        ))}
      </div>
    </dialog>
  );
}
