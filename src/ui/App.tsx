import { useEffect, useState } from 'preact/hooks';
import { newSave } from '../core';
import { t } from '../i18n';
import { askToKeepStorage, isSavingWorking, loadGame } from '../platform/storage';
import { watchForNewerTab } from '../platform/tabs';
import { MyRoom } from './myroom/MyRoom';
import { Play } from './play/Play';
import { SettingsSheet } from './screens/SettingsSheet';
import { Town } from './screens/Town';
import { Store } from './store';

type Screen = { name: 'town' } | { name: 'room'; id: string } | { name: 'myroom' };
type Boot = { status: 'loading' } | { status: 'ready'; store: Store } | { status: 'problem'; reason: 'corrupt' | 'too-new' };

/** The whole game: loads the save, then shows the town or a room. */
export function App() {
  const [boot, setBoot] = useState<Boot>({ status: 'loading' });
  const [screen, setScreen] = useState<Screen>({ name: 'town' });
  const [otherTab, setOtherTab] = useState(false);
  const [settings, setSettings] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadGame().then((result) => {
      if (!alive) return;
      if (result.status === 'loaded') setBoot({ status: 'ready', store: new Store(result.state, result.rev) });
      else if (result.status === 'new') setBoot({ status: 'ready', store: Store.startNew() });
      else setBoot({ status: 'problem', reason: result.reason });
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (boot.status !== 'ready') return;
    return watchForNewerTab(() => {
      boot.store.stop();
      setOtherTab(true);
    });
  }, [boot]);

  if (boot.status === 'loading') return <div class="app"><Sky /><p class="loading">{t('loading')}</p></div>;
  if (boot.status === 'problem') {
    return (
      <div class="app">
        <Sky />
        <div class="notice card">
          <p>{t(boot.reason === 'too-new' ? 'tooNew' : 'corrupt')}</p>
          {boot.reason === 'corrupt' && (
            <button class="button button-danger" type="button" onClick={() => setBoot({ status: 'ready', store: new Store(newSave(), 0) })}>
              {t('startFresh')}
            </button>
          )}
        </div>
      </div>
    );
  }

  const { store } = boot;
  return (
    <div class="app">
      <Sky />
      {screen.name === 'town' && (
        <Town
          store={store}
          onOpen={(id) => setScreen({ name: 'room', id })}
          onMyRoom={() => setScreen({ name: 'myroom' })}
          onSettings={() => setSettings(true)}
        />
      )}
      {screen.name === 'room' && (
        <Play
          key={screen.id}
          store={store}
          roomId={screen.id}
          onHome={() => setScreen({ name: 'town' })}
          onFirstPlace={() => void askToKeepStorage()}
        />
      )}
      {screen.name === 'myroom' && <MyRoom store={store} onHome={() => setScreen({ name: 'town' })} />}
      {settings && <SettingsSheet store={store} onClose={() => setSettings(false)} />}
      {otherTab && (
        <div class="toast">
          <span>{t('otherTab')}</span>
          <button class="button button-small" type="button" onClick={() => location.reload()}>{t('reload')}</button>
        </div>
      )}
      {!otherTab && !isSavingWorking() && <div class="toast">{t('saveProblem')}</div>}
    </div>
  );
}

/** Soft clouds drifting by, drawn with CSS so they cost nothing to download. */
function Sky() {
  return (
    <div class="sky" aria-hidden="true">
      <div class="drift drift-1" />
      <div class="drift drift-2" />
      <div class="drift drift-3" />
    </div>
  );
}
