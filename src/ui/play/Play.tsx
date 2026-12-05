import { useEffect, useRef, useState } from 'preact/hooks';
import { icon, loadArt } from '../../art';
import { furnitureById, loadRoom, myRoomContent, roomById, rooms } from '../../content';
import {
  freeRoomState,
  newRoomState,
  restoreRoomState,
  roomProgress,
  roomUnlocks,
  solveRoom,
  today,
  type RoomModel,
  type RoomState,
} from '../../core';
import { t } from '../../i18n';
import { prefersCalm } from '../../platform/motion';
import { Icon } from '../common/Icon';
import { PhotoMode } from '../common/PhotoMode';
import { useSave, type Store } from '../store';
import { RoomController, type ControllerInfo } from './controller';

/**
 * One room on screen: the buttons around it, and the room controller that
 * does the work. Saves after every change: while unpacking, the room in
 * progress; once finished, how the room is arranged.
 */
export function Play({
  store,
  roomId,
  onHome,
  onFirstPlace,
}: {
  store: Store;
  roomId: string;
  onHome: () => void;
  onFirstPlace: () => void;
}) {
  const save = useSave(store);
  const room = roomById(roomId);
  const [model, setModel] = useState<RoomModel | null>(null);
  const [info, setInfo] = useState<ControllerInfo>({ canUndo: false, zoomed: false });
  const [finished, setFinished] = useState(false);
  const [scene, setScene] = useState(false);
  const [photo, setPhoto] = useState(false);
  const [free, setFree] = useState(roomProgress(store.get(), roomId).done !== '');
  const [unlocked, setUnlocked] = useState<string[]>([]);
  const area = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const porch = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const controller = useRef<RoomController | null>(null);

  useEffect(() => {
    if (!room) return;
    let alive = true;
    void loadRoom(room).then((m) => alive && setModel(m));
    return () => {
      alive = false;
    };
  }, [roomId]);

  useEffect(() => {
    if (!model || !area.current || !stage.current || !porch.current || !overlay.current) return;
    const progress = roomProgress(store.get(), roomId);
    const done = progress.done !== '';
    let initial: RoomState;
    if (done) {
      // A finished room opens as it was left. (No layout saved, e.g. from an old backup: lay it out neatly.)
      const placed = progress.layout?.placed ?? solveRoom(model).placed;
      initial = restoreRoomState(model, freeRoomState(placed, progress.layout?.open ?? [], progress.kumo !== '', model.boxes.map((b) => b.id)));
    } else {
      initial = restoreRoomState(model, store.get().plays[roomId] ?? newRoomState());
    }
    const c = new RoomController(
      { area: area.current, stage: stage.current, porch: porch.current, overlay: overlay.current },
      model,
      initial,
      done ? 'free' : 'unpack',
      prefersCalm(),
      {
        onState: (state) =>
          store.update((s) => {
            const progressNow = s.rooms[roomId] ?? { done: '', kumo: '', layout: null };
            if (progressNow.done) progressNow.layout = { placed: state.placed, open: state.open };
            else s.plays[roomId] = state;
            s.rooms[roomId] = progressNow;
          }),
        onInfo: setInfo,
        onComplete: (state) => {
          store.update((s) => {
            s.rooms[roomId] = {
              done: today(),
              kumo: s.rooms[roomId]?.kumo || (state.kumo ? today() : ''),
              layout: { placed: state.placed, open: state.open },
            };
            delete s.plays[roomId];
          });
          // What this room adds to My Room, shown on the finish card.
          const index = rooms.findIndex((r) => r.id === roomId);
          const room = rooms[index];
          if (room) {
            const gained = roomUnlocks(room, index, state.kumo, myRoomContent);
            const arts = [...gained.things.map((d) => d.art), ...gained.pieces.map((p) => furnitureById(p)?.art).filter((a): a is string => !!a)];
            void loadArt(arts).then(() => setUnlocked(arts));
          }
          setTimeout(() => {
            c.celebrate();
            setScene(true);
            void c.playArrival().then(() => {
              setScene(false);
              setFree(true);
              setFinished(true);
            });
          }, 450);
        },
        onKumo: () =>
          store.update((s) => {
            const p = s.rooms[roomId] ?? { done: '', kumo: '', layout: null };
            if (!p.kumo) p.kumo = today();
            s.rooms[roomId] = p;
          }),
        onPlaced: () => {
          if (store.get().stats.placed === 0) onFirstPlace();
          store.update((s) => {
            s.stats.placed += 1;
          });
        },
      },
    );
    controller.current = c;
    // Development server only: poke at the room from the browser console (window.skyRoom).
    if (import.meta.env.DEV) (window as unknown as { skyRoom: unknown }).skyRoom = { model, controller: c, solve: () => solveRoom(model) };
    return () => {
      c.destroy();
      controller.current = null;
    };
  }, [model]);

  const sound = save.settings.sound;
  return (
    <div class={`play${scene ? ' is-scene' : ''}${photo ? ' is-photo' : ''}`}>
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
        {free ? (
          <button class="round-button" type="button" aria-label={t('photo')} onClick={() => setPhoto(true)}>
            <Icon name="ui/camera" />
          </button>
        ) : (
          <button class="round-button" type="button" aria-label={t('hint')} onClick={() => controller.current?.hint()}>
            <Icon name="ui/sparkle" />
          </button>
        )}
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
          {!model && <p class="loading">{t('loading')}</p>}
        </div>
        <div class="porch-slot" ref={porch} />
      </div>
      <div class="overlay" ref={overlay} />
      {photo && controller.current && (
        <PhotoMode name={roomId} take={() => controller.current!.photo()} onClose={() => setPhoto(false)} />
      )}
      {finished && (
        <div class="finish" role="dialog" aria-label={t('allDone')}>
          <div class="finish-card">
            <div class="finish-badge">
              <Icon name="ui/check" />
            </div>
            <p class="finish-title">{t('allDone')}</p>
            {unlocked.length > 0 && (
              <div class="unlock-row" aria-label={t('newForMyRoom')}>
                <Icon name="ui/myroom" class="unlock-home" />
                {unlocked.map((art) => (
                  <img key={art} class="unlock-thing" src={icon(art)} alt="" draggable={false} />
                ))}
              </div>
            )}
            <div class="finish-buttons">
              <button class="round-button round-big" type="button" aria-label={t('home')} onClick={onHome}>
                <Icon name="ui/home" />
              </button>
              <button
                class="round-button round-big round-go"
                type="button"
                aria-label={t('keepArranging')}
                onClick={() => {
                  controller.current?.setFree();
                  setFinished(false);
                }}
              >
                <Icon name="ui/hand" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
