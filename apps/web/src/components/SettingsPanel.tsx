'use client';

import Toggle from '@/components/ui/Toggle';
import { tr, useGameStore } from '@/lib/gameStore';

/**
 * Shared player settings — used by the main-menu screen and the in-game
 * burger modal. Persists per user (device + account), see gameStore.
 */
export default function SettingsPanel({ compact = false }: { compact?: boolean }) {
  const lang = useGameStore((state) => state.lang);
  const settings = useGameStore((state) => state.settings);
  const setSettings = useGameStore((state) => state.setSettings);
  const online = useGameStore((state) => state.online);
  const ru = lang === 'ru';

  return (
    <div className="settingsPanel">
      <div className="settingsRow">
        <span>{tr(lang, 'music')}</span>
        <Toggle checked={settings.music} onChange={(value) => setSettings({ music: value })} label={tr(lang, 'music')} />
      </div>
      <div className="settingsRow">
        <span>{tr(lang, 'sound')}</span>
        <Toggle checked={settings.sound} onChange={(value) => setSettings({ sound: value })} label={tr(lang, 'sound')} />
      </div>
      <div className="settingsRow">
        <span>{tr(lang, 'background')}</span>
        <span className="segRow">
          <button className={`segBtn${settings.backgroundMode === 'snow' ? ' on' : ''}`} onClick={() => setSettings({ backgroundMode: 'snow' })}>{tr(lang, 'snow')}</button>
          <button className={`segBtn${settings.backgroundMode === 'water' ? ' on' : ''}`} onClick={() => setSettings({ backgroundMode: 'water' })}>{tr(lang, 'sea')}</button>
          <button className={`segBtn${settings.backgroundMode === 'color' ? ' on' : ''}`} onClick={() => setSettings({ backgroundMode: 'color' })}>{tr(lang, 'solidColor')}</button>
          {settings.backgroundMode === 'color' && (
            <input
              type="color"
              className="colorInput"
              value={settings.backgroundColor}
              onChange={(event) => setSettings({ backgroundColor: event.target.value })}
            />
          )}
        </span>
      </div>
      <div className="settingsRow">
        <span>FPS</span>
        <Toggle checked={settings.showFps} onChange={(value) => setSettings({ showFps: value })} label="FPS" />
      </div>
      <div className="settingsRow" title={ru ? 'Индикатор соединения в онлайн-боях' : 'Connection indicator in online battles'}>
        <span>Net {online && <span className="dim">({ru ? 'онлайн' : 'online'})</span>}</span>
        <Toggle checked={settings.showNet} onChange={(value) => setSettings({ showNet: value })} label="Net" />
      </div>
      <div className="settingsRow" title={ru ? 'Двойной клик/тап по выбранному юниту завершает его ход' : 'Double click/tap on the selected unit finishes its turn'}>
        <span>{ru ? 'Двойной клик — конец хода юнита' : 'Double click finishes unit'}</span>
        <Toggle checked={settings.dblTapFinish} onChange={(value) => setSettings({ dblTapFinish: value })} label="dbl" />
      </div>
      {compact && <div className="settingsHint dim">{ru ? 'Настройки привязаны к аккаунту и устройству' : 'Settings are stored per account and device'}</div>}
    </div>
  );
}
