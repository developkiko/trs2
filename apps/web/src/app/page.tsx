'use client';

import { useEffect } from 'react';
import { useGameStore } from '@/lib/gameStore';
import { sound } from '@/lib/sound';
import LoginScreen from '@/components/LoginScreen';
import MainMenu from '@/components/MainMenu';
import SetupScreen from '@/components/SetupScreen';
import GameScreen from '@/components/GameScreen';
import EditorScreen from '@/components/EditorScreen';
import OnlineScreen from '@/components/OnlineScreen';
import { SettingsScreen, ProfileScreen } from '@/components/MenuScreens';
import AdminScreen from '@/components/AdminScreen';
import SupportScreen from '@/components/SupportScreen';
import UpdateBanner from '@/components/UpdateBanner';
import RestorePrompt from '@/components/RestorePrompt';
import { IncomingInvites } from '@/components/InviteFriends';

export default function Page() {
  const screen = useGameStore((state) => state.screen);
  const init = useGameStore((state) => state.init);

  useEffect(() => {
    void init();
    // browsers require a gesture before audio: unlock on the first interaction
    const unlock = () => sound().unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      const register = () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {
          // offline mode is best-effort
        });
        sound().unlock();
      };
      if (document.readyState === 'complete') register();
      else window.addEventListener('load', register, { once: true });
    }
  }, [init]);

  const shell = (content: React.ReactNode) => (
    <>
      {content}
      <IncomingInvites />
      <UpdateBanner />
      <RestorePrompt />
    </>
  );

  switch (screen) {
    case 'loading':
      return shell(
        <main className="menuShell">
          <div className="panel menuPanel"><h1 className="brandTitle">The Real Skirmish</h1><p className="loadingText">…</p></div>
        </main>
      );
    case 'login':
      return shell(<LoginScreen />);
    case 'menu':
      return shell(<MainMenu />);
    case 'setup':
      return shell(<SetupScreen />);
    case 'game':
      return shell(<GameScreen />);
    case 'editor':
      return shell(<EditorScreen />);
    case 'online':
      return shell(<OnlineScreen />);
    case 'settings':
      return shell(<SettingsScreen />);
    case 'profile':
      return shell(<ProfileScreen />);
    case 'support':
      return shell(<SupportScreen />);
    case 'admin':
      return shell(<AdminScreen />);
    default:
      return null;
  }
}
