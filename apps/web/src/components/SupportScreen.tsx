'use client';

import { useEffect, useState } from 'react';
import { tr, useGameStore } from '@/lib/gameStore';
import { SUPPORT_DAYS_PER_RATE, SUPPORT_RATE_USD } from '@/lib/supporters';
import { IconHeart, IconStar } from './icons';

interface SupportPayload {
  links: Array<{ platform: string; url: string | null; note?: string }>;
  supporter: {
    supporterUntil: string | null;
    active: boolean;
    daysLeft: number;
    history: Array<{ id: string; amountUsd: number; grantsDays: number; source: string; note: string; createdAt: string }>;
  } | null;
}

export default function SupportScreen() {
  const lang = useGameStore((state) => state.lang);
  const serverAuth = useGameStore((state) => state.serverAuth);
  const user = useGameStore((state) => state.user);
  const setScreen = useGameStore((state) => state.setScreen);
  const ru = lang === 'ru';
  const [data, setData] = useState<SupportPayload | null>(null);

  useEffect(() => {
    fetch('/api/support')
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => setData(payload))
      .catch(() => setData({ links: [], supporter: null }));
  }, []);

  const supporter = data?.supporter ?? null;

  return (
    <main className="menuShell">
      <div className="panel supportPanel">
        <h1 className="panelTitle"><IconHeart size={18} /> {ru ? 'Поддержать проект' : 'Support the project'}</h1>

        {supporter?.active && (
          <div className="supporterBadge">
            <IconStar size={14} />
            <span>
              {ru ? 'Поддержавший' : 'Supporter'}
              {' · '}
              {ru ? 'ещё' : 'for'} {supporter.daysLeft} {ru ? plural(supporter.daysLeft, 'день', 'дня', 'дней') : supporter.daysLeft === 1 ? 'day' : 'days'}
            </span>
          </div>
        )}

        <p className="supportIntro">
          {ru
            ? 'Сервера, база данных и домен стоят денег — игра бесплатной остаётся благодаря поддержке. Статус «Поддержавший» даёт только косметические преимущества и не влияет на баланс: бейдж в профиле и будущие украшения.'
            : 'Servers, the database and the domain cost money — the game stays free thanks to supporters. The Supporter status grants cosmetic perks only and never affects balance: a profile badge and future decorations.'}
        </p>

        <div className="tierCard">
          <div className="tierPrice">${SUPPORT_RATE_USD}</div>
          <div className="tierInfo">
            <div className="tierTitle">{ru ? '≈ 30 дней статуса' : '≈ 30 days of status'}</div>
            <div className="dim">
              {ru
                ? `Каждые $${SUPPORT_RATE_USD} продлевают статус «Поддержавший» на ${SUPPORT_DAYS_PER_RATE} дней; суммы складываются, статус не сгорает, пока активен.`
                : `Every $${SUPPORT_RATE_USD} extends the Supporter status by ${SUPPORT_DAYS_PER_RATE} days; amounts stack and unused time carries over.`}
            </div>
          </div>
        </div>

        <div className="supportPlatforms">
          {(data?.links ?? []).map((link) => (
            <a
              key={link.platform}
              className="menuButton supportPlatformBtn"
              href={link.url ?? undefined}
              target={link.url ? '_blank' : undefined}
              rel="noreferrer"
              aria-disabled={!link.url}
              onClick={(event) => {
                if (!link.url) {
                  event.preventDefault();
                }
              }}
            >
              <span className="supportPlatformName">{link.platform}</span>
              {link.url
                ? <span className="supportPlatformGo">{ru ? 'перейти' : 'open'}</span>
                : <span className="supportPlatformSoon">{link.note ?? (ru ? 'скоро' : 'soon')}</span>}
            </a>
          ))}
          {data === null && <div className="dim">…</div>}
        </div>

        {serverAuth && supporter && supporter.history.length > 0 && (
          <div className="supportHistory">
            <div className="friendSectionTitle">{ru ? `История пополнений${user ? ` · ${user.username}` : ''}` : `Donation history${user ? ` · ${user.username}` : ''}`}</div>
            {supporter.history.map((entry) => (
              <div key={entry.id} className="historyRow">
                <span className="historyAmount">${entry.amountUsd.toFixed(2)}</span>
                <span className="dim">{new Date(entry.createdAt).toLocaleDateString()}</span>
                <span className="dim historyDays">
                  {ru ? `+${entry.grantsDays} ${plural(entry.grantsDays, 'день', 'дня', 'дней')}` : `+${entry.grantsDays}d`}
                </span>
              </div>
            ))}
            <div className="dim supportUntil">
              {supporter.active
                ? (ru ? `Статус активен до ${new Date(supporter.supporterUntil!).toLocaleDateString()}` : `Active until ${new Date(supporter.supporterUntil!).toLocaleDateString()}`)
                : (ru ? 'Статус истёк — любое пополнение его вернёт' : 'Status expired — any donation restores it')}
            </div>
          </div>
        )}

        {!serverAuth && (
          <div className="demoNote">{ru ? 'Войди, чтобы видеть свою историю пополнений и статус' : 'Sign in to see your donation history and status'}</div>
        )}

        <button className="menuButton secondary" onClick={() => setScreen('menu')}>{tr(lang, 'back')}</button>
      </div>
    </main>
  );
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}
