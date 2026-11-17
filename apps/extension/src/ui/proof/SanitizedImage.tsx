// UI_DESIGN.md §7.9d + S-15 — the image the server actually received, at full panel width, with an
// in-panel enlarged view. Never opens a new tab or window: the image stays inside the extension
// page. When the step sent no image the panel says so plainly instead of leaving a gap.

import { useEffect, useRef, useState } from 'preact/hooks';
import type { SanitizedContext } from '@aegis/protocol';
import { CrossIcon } from '../icons';
import { IconButton } from '../primitives/IconButton';

type ImagePart = NonNullable<SanitizedContext['image']>;

function regionCount(redactions: SanitizedContext['redactions']): number {
  const boxes = redactions.reduce((n, r) => n + r.boxes.length, 0);
  return boxes > 0 ? boxes : redactions.length;
}

function ImageViewer({ src, alt, legend, onClose }: { src: string; alt: string; legend: string; onClose: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // IconButton is a function component, so a `ref` on it would not reach the <button>.
    rootRef.current?.querySelector('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div class="a-viewer" role="dialog" aria-modal="true" aria-label="Sanitized image, enlarged" ref={rootRef}>
      <div class="a-viewer__bar">
        <IconButton label="Close enlarged image" icon={<CrossIcon />} onClick={onClose} />
      </div>
      <img class="a-viewer__img" src={src} alt={alt} />
      <p class="a-viewer__legend">{legend}</p>
    </div>
  );
}

export function SanitizedImage({ image, redactions }: { image: ImagePart | null; redactions: SanitizedContext['redactions'] }) {
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);

  if (!image) return <p class="a-empty">Text only this step (L0). No image was sent.</p>;

  const src = `data:${image.format};base64,${image.data}`;
  const alt = `Sanitized screenshot sent to the server, with ${regionCount(redactions)} regions redacted`;
  const close = () => {
    setOpen(false);
    openerRef.current?.focus(); // return focus to what opened it
  };

  return (
    <figure class="a-image">
      <button type="button" ref={openerRef} class="a-image__open" aria-label="Enlarge sanitized image" onClick={() => setOpen(true)}>
        <img class="a-image__img" src={src} alt={alt} />
      </button>
      <figcaption class="a-image__legend">{image.legend}</figcaption>
      {open && <ImageViewer src={src} alt={alt} legend={image.legend} onClose={close} />}
    </figure>
  );
}
