import { useEffect, useState } from 'preact/hooks';
import { loadArt } from '../../art';
import { floorById, myRoomContent, rooms, shellById, wallpaperById } from '../../content';
import { openRooms, roomProgress } from '../../core';
import { roomName, t } from '../../i18n';
import { shouldSuggestInstall } from '../../platform/install';
import { isUpdateReady, onUpdateReady, updateNow } from '../../platform/pwa';
import { shellSvg } from '../../render/svg';
import { Icon } from '../common/Icon';
import { InstallHint } from '../common/InstallHint';
import { useSave, type Store } from '../store';

/**
 * The little town on the clouds: My Room on top, then one floating house per
 * resident, opening one after another. Finished houses show their resident's
 * face (and Kumo, if found).
 */
export function Town({
  store,
  onOpen,
  onMyRoom,
  onSettings,
}: {
  store: Store;
  onOpen: (roomId: string) => void;
  onMyRoom: () => void;
  onSettings: () => void;
}) {
  const save = useSave(store);
  const open = openRooms(save, rooms.map((r) => r.id));
  const anyDone = rooms.some((r) => roomProgress(save, r.id).done);
  const [update, setUpdate] = useState(isUpdateReady());
  useEffect(() => onUpdateReady(() => setUpdate(true)), []);
  const showInstall = anyDone && !save.seen.installHint && shouldSuggestInstall();

  return (
    <div class="town scrolls">
      <header class="town-head">
        {update ? (
          <button class="button button-small button-go" type="button" onClick={updateNow}>
            {t('update')}
          </button>
        ) : (
          <span class="round-spacer" />
        )}
        <Icon name="app/kumoplay" class="town-mark" />
        <button class="round-button" type="button" aria-label={t('settingsButton')} onClick={onSettings}>
          <Icon name="ui/gear" />
        </button>
      </header>
      {showInstall && <InstallHint onDone={() => store.update((s) => void (s.seen.installHint = true))} />}
      <ul class="islands">
        <li class="island island-myroom">
          <button
            type="button"
            class={`island-button${anyDone ? '' : ' is-locked'}`}
            disabled={!anyDone}
            aria-label={anyDone ? t('myRoom') : t('myRoomLocked')}
            onClick={onMyRoom}
          >
            <HouseThumb id="my-room" shellId={myRoomContent.shell} wallpaper={save.myRoom?.wallpaper ?? myRoomContent.wallpaper} floor={save.myRoom?.floor ?? myRoomContent.floor} />
            <span class="island-badges">
              <Icon name={anyDone ? 'ui/myroom' : 'ui/lock'} label={anyDone ? t('myRoom') : t('myRoomLocked')} />
            </span>
          </button>
        </li>
        {rooms.map((room, i) => {
          const progress = roomProgress(save, room.id);
          const unlocked = open.has(room.id);
          const name = roomName(room.id, room.name);
          return (
            <li key={room.id} class={`island island-${i % 2 ? 'right' : 'left'}`}>
              <button
                type="button"
                class={`island-button${unlocked ? '' : ' is-locked'}`}
                disabled={!unlocked}
                aria-label={unlocked ? t('openRoom', { room: name }) : t('lockedRoom')}
                onClick={() => onOpen(room.id)}
              >
                <HouseThumb id={room.id} shellId={room.shell} wallpaper={room.wallpaper} floor={room.floor} />
                <span class="island-badges">
                  {!unlocked && <Icon name="ui/lock" label={t('lockedRoom')} />}
                  {progress.done && <Icon name={`residents/${room.resident.id}/face`} label={t('roomDone')} class="badge-face" />}
                  {progress.kumo && <Icon name="kumo/front" label={t('kumoFound')} />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A small picture of a house (its shell), loaded on demand. */
function HouseThumb({ id, shellId, wallpaper, floor }: { id: string; shellId: string; wallpaper: string; floor: string }) {
  const shell = shellById(shellId);
  const wp = wallpaperById(wallpaper);
  const fl = floorById(floor);
  const [html, setHtml] = useState('');
  useEffect(() => {
    if (!shell) return;
    let alive = true;
    const names = [`shells/${shell.art}/back`, `shells/${shell.art}/front`, wp?.art, fl?.art].filter((n): n is string => !!n);
    void loadArt(names).then(() => {
      if (!alive) return;
      const prefix = `thumb-${id}`;
      setHtml(shellSvg(shell.art, 'back', shell.size, wp, fl, prefix) + shellSvg(shell.art, 'front', shell.size, undefined, undefined, prefix));
    });
    return () => {
      alive = false;
    };
  }, [id, shellId, wallpaper, floor]);
  const ratio = shell ? `${shell.size[0]} / ${shell.size[1]}` : '4 / 5';
  return <span class="house-thumb" style={{ aspectRatio: ratio }} dangerouslySetInnerHTML={{ __html: html }} />;
}
