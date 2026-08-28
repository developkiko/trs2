'use client';

import { useEffect, useRef } from 'react';

/**
 * Official Telegram Login Widget, mounted by injecting the script into the
 * container. The widget script inserts its button at the script node's
 * position, so the script MUST live inside the visible container — JSX
 * <script async> would be hoisted to <head> by React 19 and the button
 * would render nowhere.
 */
export default function TgLoginButton({ bot, authPath }: { bot: string; authPath: string }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !bot) return;
    host.innerHTML = '';
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.async = true;
    script.setAttribute('data-telegram-login', bot);
    script.setAttribute('data-size', 'large');
    script.setAttribute('data-radius', '8');
    script.setAttribute('data-auth-url', authPath);
    script.setAttribute('data-request-access', 'write');
    host.appendChild(script);
    return () => {
      host.innerHTML = '';
    };
  }, [bot, authPath]);

  return <div ref={hostRef} className="tgWidgetWrap" />;
}
