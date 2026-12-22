import { useEffect, useRef, useState } from 'react';
import type { Cloud } from '../lib/cloud';
import { imageUrl } from '../lib/images';
import type { ImageRef } from '../lib/types';
import { Trash } from './Icons';

function Thumb({ cloud, image, onOpen }: { cloud: Cloud; image: ImageRef; onOpen: (url: string) => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    imageUrl(cloud, image).then(
      (u) => current && setUrl(u),
      (e: Error) => current && setError(e.message),
    );
    return () => { current = false; };
  }, [cloud, image]);

  if (error) return <div className="image image--message small">{error}</div>;
  if (!url) return <div className="image image--message small muted">Decrypting…</div>;
  return <button type="button" className="image" onClick={() => onOpen(url)} aria-label={`Open ${image.name}`}><img src={url} alt={image.name} /></button>;
}

/** Encrypted pictures: tap one to see it full size. Pass `onRemove` while editing. */
export function Images({ cloud, images, onRemove }: { cloud: Cloud; images: ImageRef[]; onRemove?: (id: string) => void }) {
  const [open, setOpen] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  if (!images.length) return null;
  return (
    <>
      <div className="images">
        {images.map((i) => (
          <div key={i.id} className="images__cell">
            <Thumb cloud={cloud} image={i} onOpen={setOpen} />
            {onRemove && <button type="button" className="icon-btn images__remove" onClick={() => onRemove(i.id)} aria-label={`Remove ${i.name}`} title="Remove"><Trash width={16} height={16} /></button>}
          </div>
        ))}
      </div>
      {open && (
        <dialog ref={dialog} className="viewer" onClose={() => setOpen('')} onClick={() => dialog.current?.close()} aria-label="Image">
          <img src={open} alt="" />
          <button type="button" className="btn viewer__close" autoFocus>Close</button>
        </dialog>
      )}
    </>
  );
}
