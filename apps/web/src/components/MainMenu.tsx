'use client';

import { useEffect, useRef, useState } from 'react';
import { tr, useGameStore } from '@/lib/gameStore';
import { IconHeart } from './icons';

/** Announcement strip: scrolls right-to-left only when the text overflows. */
function MotdBanner({ text }: { text: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scrolling, setScrolling] = useState(false);

  useEffect(() => {
    const el = boxRef.current;
    if (el) setScrolling(el.scrollWidth > el.clientWidth + 4);
  }, [text]);

  return (
    <div className="motdBanner adminNotice ok" ref={boxRef}>
      <span className={scrolling ? 'motdTrack scrolling' : 'motdTrack'}>
        {scrolling ? `${text}   •   ${text}` : text}
      </span>
    </div>
  );
}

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
      <div className="panel menuPanel mainMenuPanel">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="brandLogo" src="/assets/images/branding/logo.png" alt="The Real Skirmish" />
        <h1 className="brandTitle">The Real Skirmish</h1>
        <p className="brandSubtitle">{user?.username ?? ''}{user?.role === 'admin' ? ' · admin' : ''}</p>
        {motd && <MotdBanner text={motd} />}

        <div className="menuColumns">
          <div className="menuCol">
            <button className="menuButton" onClick={() => openSetup(mapList[0]?.id ?? 's0')}>
              {tr(lang, 'battle')}
            </button>
            <button className="menuButton" onClick={() => setScreen('online')}>
              {tr(lang, 'onlineBattle')}
            </button>
            <button className="menuButton" onClick={() => setScreen('editor')}>
              {tr(lang, 'editor')}
            </button>
          </div>
          <div className="menuCol">
            <button className="menuButton secondary" onClick={() => setScreen('profile')}>
              {tr(lang, 'profile')}
            </button>
            <button className="menuButton secondary" onClick={() => setScreen('settings')}>
              {tr(lang, 'settings')}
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
          </div>
        </div>

        <button className="langButton" onClick={() => useGameStore.getState().setLang(lang === 'ru' ? 'en' : 'ru')}>
          {lang === 'ru' ? 'EN' : 'RU'}
        </button>
      </div>
    </main>
  );
}
