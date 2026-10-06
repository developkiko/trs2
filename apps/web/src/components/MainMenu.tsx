'use client';

import { tr, useGameStore } from '@/lib/gameStore';
import { IconHeart } from './icons';

export default function MainMenu() {
  const lang = useGameStore((state) => state.lang);
  const user = useGameStore((state) => state.user);
  const serverAuth = useGameStore((state) => state.serverAuth);
  const setScreen = useGameStore((state) => state.setScreen);
  const openSetup = useGameStore((state) => state.openSetup);
  const logout = useGameStore((state) => state.logout);
  const logoutServer = useGameStore((state) => state.logoutServer);
  const mapList = useGameStore((state) => state.mapList);
  const motd = useGameStore((state) => state.siteSettings.motd);

  return (
    <main className="menuShell">
      <div className="panel menuPanel">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="brandLogo" src="/assets/images/branding/logo.png" alt="The Real Skirmish" />
        <h1 className="brandTitle">The Real Skirmish</h1>
        <p className="brandSubtitle">{user?.username ?? ''}{user?.role === 'admin' ? ' · admin' : ''}</p>
        {motd && <div className="adminNotice ok motdBanner">{motd}</div>}
        <button className="menuButton" onClick={() => openSetup(mapList[0]?.id ?? 's0')}>
          {tr(lang, 'battle')}
        </button>
        <button className="menuButton" onClick={() => setScreen('online')}>
          {tr(lang, 'onlineBattle')}
        </button>
        <button className="menuButton" onClick={() => setScreen('editor')}>
          {tr(lang, 'editor')}
        </button>
        <button className="menuButton" onClick={() => setScreen('settings')}>
          {tr(lang, 'settings')}
        </button>
        <button className="menuButton" onClick={() => setScreen('profile')}>
          {tr(lang, 'profile')}
        </button>
        <button className="menuButton supportButton" onClick={() => setScreen('support')}>
          <IconHeart size={15} /> {lang === 'ru' ? 'Поддержать' : 'Support'}
        </button>
        {user?.role === 'admin' && (
          <button className="menuButton adminButton" onClick={() => setScreen('admin')}>
            {tr(lang, 'adminPanel')}
          </button>
        )}
        <button className="menuButton secondary" onClick={() => (serverAuth ? logoutServer() : logout())}>
          {tr(lang, 'logout')}
        </button>
        <button className="langButton" onClick={() => useGameStore.getState().setLang(lang === 'ru' ? 'en' : 'ru')}>
          {lang === 'ru' ? 'EN' : 'RU'}
        </button>
      </div>
    </main>
  );
}
