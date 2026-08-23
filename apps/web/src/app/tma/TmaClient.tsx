'use client';

import { useEffect, useState } from 'react';
import { signIn } from 'next-auth/react';
import { useGameStore } from '@/lib/gameStore';

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        ready: () => void;
        expand: () => void;
        colorScheme: 'light' | 'dark';
        themeParams: Record<string, string>;
        setHeaderColor?: (color: string) => void;
        setBackgroundColor?: (color: string) => void;
      };
    };
  }
}

type TmaState = 'checking' | 'no-telegram' | 'no-bot' | 'signing' | 'ok' | 'failed';

export default function TmaClient() {
  const [state, setState] = useState<TmaState>('checking');
  const setScreen = useGameStore((state) => state.setScreen);
  const lang = useGameStore((state) => state.lang);

  useEffect(() => {
    const run = async () => {
      const webApp = window.Telegram?.WebApp;
      if (!webApp) {
        setState('no-telegram');
        return;
      }
      try {
        webApp.ready();
        webApp.expand?.();
        if (webApp.colorScheme === 'dark') {
          document.documentElement.style.setProperty('color-scheme', 'dark');
        }
      } catch {
        // older clients
      }

      const config = await fetch('/api/telegram/config').then((response) => response.json()).catch(() => null);
      if (!config?.enabled) {
        setState('no-bot');
        return;
      }

      setState('signing');
      const result = await signIn('telegram-initdata', { initData: webApp.initData, redirect: false, json: true });
      if (result?.ok) {
        // refresh the app session state, then enter the game UI
        await useGameStore.getState().init();
        setState('ok');
        setScreen('menu');
      } else {
        setState('failed');
      }
    };
    void run();
  }, [setScreen]);

  useEffect(() => {
    if (state !== 'ok') return;
    // the main page renders inside /tma via the store; nothing else to do
  }, [state]);

  const ru = lang === 'ru';
  const message: Record<TmaState, string> = {
    checking: ru ? 'Проверяем Telegram…' : 'Checking Telegram…',
    'no-telegram': ru ? 'Открой эту страницу внутри Telegram (Mini App).' : 'Open this page inside Telegram (Mini App).',
    'no-bot': ru ? 'Бот ещё не настроен (TELEGRAM_BOT_TOKEN).' : 'Bot is not configured yet (TELEGRAM_BOT_TOKEN).',
    signing: ru ? 'Входим через Telegram…' : 'Signing in via Telegram…',
    ok: ru ? 'Готово!' : 'Ready!',
    failed: ru ? 'Не удалось войти. Попробуй позже.' : 'Sign-in failed. Try again later.',
  };

  return (
    <main className="menuShell">
      <div className="panel menuPanel">
        <h1 className="brandTitle">The Real Skirmish</h1>
        {state !== 'ok' && <p className="brandSubtitle">{message[state]}</p>}
        {state === 'no-telegram' && (
          <a className="menuButton" href="/">{ru ? 'Открыть сайт' : 'Open the site'}</a>
        )}
        {state === 'ok' && <p className="brandSubtitle">{ru ? 'Загружаем меню…' : 'Loading menu…'}</p>}
      </div>
    </main>
  );
}
