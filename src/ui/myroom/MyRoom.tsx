import { useEffect, useRef, useState } from 'preact/hooks';
import { icon, loadArt } from '../../art';
import { catalogFor, floorById, freshMyRoom, furnitureById, myRoomArtNames, wallpaperById } from '../../content';
import type { MyRoomState } from '../../core';
import { t } from '../../i18n';
import { prefersCalm } from '../../platform/motion';
import { Icon } from '../common/Icon';
import { PhotoMode } from '../common/PhotoMode';
import { useSave, type Store } from '../store';
import { DecorController } from './decor';

type Tab = 'things' | 'furniture' | 'walls';

/**
 * My Room: the room, and a drawer of everything unlocked so far. Drag a tile
 * into the room (or tap it to put it somewhere free), drag things back to the
 * drawer to put them away. Saves after every change.
 */
export function MyRoom({ store, onHome }: { store: Store; onHome: () => void }) {
  const save = useSave(store);
  const catalog = catalogFor(save);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>('things');
  const [info, setInfo] = useState({ canUndo: false, zoomed: false, full: false });
  const [photo, setPhoto] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const controller = useRef<DecorController | null>(null);
  const initial = useRef<MyRoomState>(save.myRoom ?? freshMyRoom());

  useEffect(() => {
    let alive = true;
    void loadArt(myRoomArtNames(initial.current, catalog)).then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!ready || !area.current || !stage.current || !drawer.current || !overlay.current) return;
    if (!store.get().myRoom) store.update((s) => void (s.myRoom = initial.current));
    const c = new DecorController(
      { area: area.current, stage: stage.current, drawer: drawer.current, overlay: overlay.current },
      store.get().myRoom ?? initial.current,
      prefersCalm(),
      {
        onState: (state) => store.update((s) => void (s.myRoom = state)),
        onInfo: setInfo,
      },
    );
    controller.current = c;
    return () => {
      c.destroy();
      controller.current = null;
    };
  }, [ready]);

  const sound = save.settings.sound;
  const current = save.myRoom ?? initial.current;
  return (
    <div class={`play my-room${photo ? ' is-photo' : ''}`}>
      <div class="topbar">
        <button class="round-button" type="button" aria-label={t('home')} onClick={onHome}>
          <Icon name="ui/home" />
        </button>
        <span class="topbar-gap" />
        {info.zoomed && (
          <button class="round-button" type="button" aria-label={t('fit')} onClick={() => controller.current?.fit()}>
            <Icon name="ui/fit" />
          </button>
        )}
        <button class="round-button" type="button" aria-label={t('undo')} disabled={!info.canUndo} onClick={() => controller.current?.undo()}>
          <Icon name="ui/undo" />
        </button>
        <button class="round-button" type="button" aria-label={t('photo')} onClick={() => setPhoto(true)}>
          <Icon name="ui/camera" />
        </button>
        <button
          class="round-button"
          type="button"
          aria-label={t(sound ? 'soundOn' : 'soundOff')}
          aria-pressed={sound}
          onClick={() => store.update((s) => void (s.settings.sound = !s.settings.sound))}
        >
          <Icon name={sound ? 'ui/sound-on' : 'ui/sound-off'} />
        </button>
      </div>
      <div class="play-area" ref={area}>
        <div class="stage" ref={stage}>
          {!ready && <p class="loading">{t('loading')}</p>}
        </div>
        <div class="drawer">
          <div class="drawer-tabs" role="tablist">
            {(
              [
                ['things', 'ui/things', t('tabThings')],
                ['furniture', 'ui/furniture', t('tabFurniture')],
                ['walls', 'ui/walls', t('tabWalls')],
              ] as const
            ).map(([id, art, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-label={label}
                class={`drawer-tab${tab === id ? ' is-on' : ''}`}
                onClick={() => setTab(id)}
              >
                <Icon name={art} />
              </button>
            ))}
          </div>
          <div class="drawer-list" ref={drawer} aria-label={t('putAway')}>
            {ready && tab === 'things' &&
              catalog.things.map(({ ref, def }) => (
                <div key={ref} class="tile" data-tile="thing" data-ref={ref} role="button" aria-label={def.id}>
                  <img src={icon(def.art)} alt="" draggable={false} />
                </div>
              ))}
            {ready && tab === 'furniture' &&
              catalog.pieces.map((id) => {
                const def = furnitureById(id);
                return def ? (
                  <div key={id} class="tile tile-piece" data-tile="piece" data-ref={id} role="button" aria-label={id}>
                    <img src={icon(def.art)} alt="" draggable={false} />
                  </div>
                ) : null;
              })}
            {ready && tab === 'walls' && (
              <>
                {catalog.wallpapers.map((id) => {
                  const p = wallpaperById(id);
                  return p ? (
                    <div
                      key={`w-${id}`}
                      class={`tile tile-pattern tile-wall${current.wallpaper === id ? ' is-on' : ''}`}
                      data-tile="wallpaper"
                      data-ref={id}
                      role="button"
                      aria-label={id}
                      style={{ backgroundImage: `url("${icon(p.art)}")` }}
                    />
                  ) : null;
                })}
                {catalog.floors.map((id) => {
                  const p = floorById(id);
                  return p ? (
                    <div
                      key={`f-${id}`}
                      class={`tile tile-pattern tile-floor${current.floor === id ? ' is-on' : ''}`}
                      data-tile="floor"
                      data-ref={id}
                      role="button"
                      aria-label={id}
                      style={{ backgroundImage: `url("${icon(p.art)}")` }}
                    />
                  ) : null;
                })}
              </>
            )}
          </div>
        </div>
      </div>
      <div class="overlay" ref={overlay} />
      {info.full && <div class="toast">{t('roomFull')}</div>}
      {photo && controller.current && (
        <PhotoMode name="my-room" take={() => controller.current!.photo()} onClose={() => setPhoto(false)} />
      )}
    </div>
  );
}
