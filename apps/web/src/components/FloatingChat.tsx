'use client';

import { useEffect, useRef, useState } from 'react';
import { useGameStore } from '@/lib/gameStore';
import { IconCancel, IconChat } from './icons';

/**
 * Floating chat for online rooms and battles: collapsed to a button with an
 * unread badge, opens into a small transcript + input. Hidden entirely outside
 * online sessions.
 */
export default function FloatingChat() {
  const lang = useGameStore((state) => state.lang);
  const online = useGameStore((state) => state.online);
  const toggleChat = useGameStore((state) => state.toggleChat);
  const sendChat = useGameStore((state) => state.sendChat);
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const ru = lang === 'ru';

  const active = Boolean(online && (online.status === 'lobby' || online.status === 'running' || online.status === 'finished'));
  const banned = Boolean(online?.chatBannedUntil && online.chatBannedUntil > Date.now());

  useEffect(() => {
    if (online?.chatOpen && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [online?.chat, online?.chatOpen]);

  if (!active || !online) return null;

  const submit = () => {
    const text = draft.trim();
    if (!text || banned) return;
    sendChat(text);
    setDraft('');
  };

  if (!online.chatOpen) {
    return (
      <button
        className="chatFab"
        title={ru ? 'Чат' : 'Chat'}
        onClick={() => toggleChat(true)}
      >
        <IconChat size={18} />
        {online.chatUnread > 0 && <span className="chatFabBadge">{online.chatUnread > 9 ? '9+' : online.chatUnread}</span>}
      </button>
    );
  }

  return (
    <div className="chatPanel">
      <div className="chatPanelHead">
        <span>{ru ? 'Чат' : 'Chat'}</span>
        <button className="segBtn" title={ru ? 'Скрыть' : 'Hide'} onClick={() => toggleChat(false)}>
          <IconCancel size={11} />
        </button>
      </div>
      <div className="chatList" ref={listRef}>
        {online.chat.length === 0 && <div className="dim">{ru ? 'Сообщений пока нет — напиши первым' : 'No messages yet — say hi'}</div>}
        {online.chat.map((message, index) => (
          <div key={index} className={`chatMsg${message.mine ? ' mine' : ''}`}>
            <span className="chatFrom">{message.from}:</span> {message.text}
          </div>
        ))}
      </div>
      {banned ? (
        <div className="chatBanNote">
          {ru
            ? `Чат недоступен до ${new Date(online.chatBannedUntil!).toLocaleString()}`
            : `Chat blocked until ${new Date(online.chatBannedUntil!).toLocaleString()}`}
        </div>
      ) : (
        <div className="chatInputRow">
          <input
            className="fieldInput"
            maxLength={200}
            value={draft}
            placeholder={ru ? 'Сообщение…' : 'Message…'}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submit();
              }
            }}
          />
          <button className="menuButton compact" disabled={!draft.trim()} onClick={submit}>↩</button>
        </div>
      )}
    </div>
  );
}
