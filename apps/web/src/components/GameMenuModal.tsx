'use client';

import { useState } from 'react';
import SettingsPanel from '@/components/SettingsPanel';
import { tr, useGameStore } from '@/lib/gameStore';

/**
 * In-game burger menu: stays inside the battle, overlay + scroll lock.
 * Items: back / settings / save game (offline) / reconnect (online).
 */
export default function GameMenuModal() {
  const lang = useGameStore((state) => state.lang);
  const open = useGameStore((state) => state.gameMenuOpen);
  const setOpen = useGameStore((state) => state.setGameMenuOpen);
  const engine = useGameStore((state) => state.engine);
  const online = useGameStore((state) => state.online);
  const saveGame = useGameStore((state) => state.saveGame);
  const connectOnline = useGameStore((state) => state.connectOnline);
  const disconnectOnline = useGameStore((state) => state.disconnectOnline);
  const setScreen = useGameStore((state) => state.setScreen);
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const [note, setNote] = useState('');
  const ru = lang === 'ru';

  if (!open || !engine) return null;

  const isOnline = online !== null;
  const canReconnect = isOnline && online.status !== 'lobby';

  const onSave = () => {
    const name = window.prompt(ru ? 'Название сохранения' : 'Save name', `Сохранение ${useGameStore.getState().saves.length + 1}`);
    if (name === null) return;
    const ok = saveGame(name);
    setNote(ok ? (ru ? 'Сохранено ✓' : 'Saved ✓') : (ru ? 'Сохранение недоступно' : 'Save unavailable'));
    setTimeout(() => setNote(''), 1600);
  };

  const leaveToMenu = () => {
    // leaving an online battle MUST drop the session: a live socket would keep
    // feeding snapshots into whatever battle opens next
    if (useGameStore.getState().online) useGameStore.getState().disconnectOnline();
    setOpen(false);
    setTab('main');
    setScreen('menu');
  };

  const onReconnect = () => {
    const matchId = online?.matchId;
    if (!matchId) return;
    disconnectOnline();
    void connectOnline(matchId);
    setNote(ru ? 'Переподключение…' : 'Reconnecting…');
    setTimeout(() => {
      setOpen(false);
      setTab('main');
    }, 600);
  };

  return (
    <div className="modalBackdrop gameMenuBackdrop" onClick={() => { setOpen(false); setTab('main'); }}>
      <div className="panel gameMenuPanel" onClick={(event) => event.stopPropagation()}>
        <h2 className="panelTitle">{tab === 'main' ? (ru ? 'Меню игры' : 'Game menu') : tr(lang, 'settings')}</h2>

        {tab === 'main' && (
          <>
            <div className="menuColumns">
              <div className="menuCol">
                <button className="menuButton" onClick={() => { setOpen(false); }}>{ru ? '↩ Вернуться' : '↩ Back to game'}</button>
                <button className="menuButton" onClick={() => setTab('settings')}>{tr(lang, 'settings')}</button>
                {!isOnline && (
                  <button className="menuButton" onClick={onSave} disabled={engine.status !== 'running'}>{ru ? '💾 Сохранить' : '💾 Save'}</button>
                )}
              </div>
              <div className="menuCol">
                {isOnline && (
                  <button className="menuButton" onClick={onReconnect} disabled={!canReconnect} title={canReconnect ? '' : (ru ? 'Нет активного матча' : 'No active match')}>
                    {ru ? '⟳ Переподкл.' : '⟳ Reconnect'}
                  </button>
                )}
                <button className="menuButton secondary" onClick={leaveToMenu}>{ru ? 'Выйти в меню' : 'Leave to menu'}</button>
              </div>
            </div>
            {note && <div className="gameMenuNote">{note}</div>}
          </>
        )}

        {tab === 'settings' && (
          <>
            <SettingsPanel compact />
            <button className="menuButton secondary" onClick={() => setTab('main')}>{tr(lang, 'back')}</button>
          </>
        )}
      </div>
    </div>
  );
}
