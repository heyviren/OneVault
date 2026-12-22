import { useEffect, useRef, useState } from 'react';
import type { Cloud } from '../lib/cloud';
import { imageUrl, saveFile } from '../lib/images';
import type { ImageRef } from '../lib/types';
import { File as FileIcon, Trash } from './Icons';
import { useToast } from './Toast';

const size = (n: number) => (n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(1)} MB`);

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

/** Encrypted pictures and files: tap a picture to see it full size, or a file to save it. Pass `onRemove` while editing. */
export function Images({ cloud, images, onRemove }: { cloud: Cloud; images: ImageRef[]; onRemove?: (id: string) => void }) {
  const [open, setOpen] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  const toast = useToast();
  if (!images.length) return null;
  const pictures = images.filter((i) => !i.file);
  const files = images.filter((i) => i.file);
  const save = (i: ImageRef) => saveFile(cloud, i).catch(() => toast.show('The file could not be opened. Check your connection.'));
  return (
    <>
      {files.map((i) => (
        <div key={i.id} className="file">
          <button type="button" className="file__open" onClick={() => save(i)} aria-label={`Save ${i.name}`}><FileIcon /> <span className="file__name">{i.name}</span> <span className="muted small">{size(i.file!.size)}</span></button>
          {onRemove && <button type="button" className="icon-btn danger" onClick={() => onRemove(i.id)} aria-label={`Remove ${i.name}`} title="Remove"><Trash width={16} height={16} /></button>}
        </div>
      ))}
      {pictures.length > 0 && <div className="images">
        {pictures.map((i) => (
          <div key={i.id} className="images__cell">
            <Thumb cloud={cloud} image={i} onOpen={setOpen} />
            {onRemove && <button type="button" className="icon-btn images__remove" onClick={() => onRemove(i.id)} aria-label={`Remove ${i.name}`} title="Remove"><Trash width={16} height={16} /></button>}
          </div>
        ))}
      </div>}
      {open && (
        <dialog ref={dialog} className="viewer" onClose={() => setOpen('')} onClick={() => dialog.current?.close()} aria-label="Image">
          <img src={open} alt="" />
          <button type="button" className="btn viewer__close" autoFocus>Close</button>
        </dialog>
      )}
    </>
  );
}
