import { useState } from 'preact/hooks';
import type { Rect } from '../../content/format';
import { today } from '../../core';
import { t } from '../../i18n';
import { downloadBlob } from '../../platform/files';
import { svgToPng } from '../../render/compose';
import { sfx } from '../../sound/sfx';
import { Icon } from './Icon';

/** Width of a saved photo in pixels. */
const PHOTO_WIDTH = 2000;

/**
 * Photo mode: the buttons step away, leaving the room, and a shutter button
 * saves it as a PNG picture on the device (a plain download: no sharing to
 * other apps). If the browser will not download, the photo is shown to be
 * saved with a long press instead.
 */
export function PhotoMode({ name, take, onClose }: { name: string; take: () => { svg: string; view: Rect }; onClose: () => void }) {
  const [flash, setFlash] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);

  const shoot = async () => {
    setFlash(true);
    sfx.tick();
    setTimeout(() => setFlash(false), 350);
    const { svg, view } = take();
    const width = PHOTO_WIDTH;
    const height = Math.round((width * view[3]) / view[2]);
    const sized = svg.replace(/width="[^"]+" height="[^"]+"/, `width="${width}" height="${height}"`);
    const blob = await svgToPng(sized, width, height);
    if (blob) {
      downloadBlob(`sky-room-${name}-${today()}.png`, blob);
      setNote(t('photoSaved'));
      setTimeout(() => setNote(null), 1800);
    } else {
      setFallback(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`);
      setNote(t('photoFallback'));
    }
  };

  return (
    <div class="photo-mode">
      {flash && <div class="photo-flash" />}
      {fallback && (
        <div class="photo-fallback" onClick={() => setFallback(null)}>
          <img src={fallback} alt={t('photo')} />
        </div>
      )}
      <div class="photo-bar">
        <button class="round-button" type="button" aria-label={t('close')} onClick={onClose}>
          <Icon name="ui/close" />
        </button>
        <button class="round-button round-big round-go" type="button" aria-label={t('takePhoto')} onClick={() => void shoot()}>
          <Icon name="ui/camera" />
        </button>
        <span class="round-spacer" />
      </div>
      {note && (
        <p class="photo-note" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
