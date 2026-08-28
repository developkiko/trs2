# Deploy: Vercel + Neon + Cloudflare

## Что вводить в Vercel (Environment Variables при импорте)

Вставь эти переменные (Project → Settings → Environment Variables):

| Name | Value | Когда нужна |
|---|---|---|
| `AUTH_SECRET` | `FE3tN2H8ilEeuZToR2QdD99Hd+hCvqqU2QYZ91iNL0s=` | сразу |
| `AUTH_TRUST_HOST` | `true` | сразу |
| `ADMIN_USERNAME` | `admin` | сразу |
| `ADMIN_PASSWORD` | `QWEzxc123!@#` | сразу |
| `DATABASE_URL` | строка из Neon (пул соединений, `...pooler...?sslmode=require`) | после создания Neon |
| `NEXT_PUBLIC_REALTIME_URL` | `https://the-real-skirmish-realtime.<твой-subdomain>.workers.dev` | после деплоя воркера |
| `TELEGRAM_BOT_TOKEN` | токен от @BotFather (сейчас: @therealskirmish_bot, задан в Vercel production) | опционально |
| `TELEGRAM_BOT_USERNAME` | имя бота без @ | опционально |

Без `DATABASE_URL` сайт работает в демо-режиме (вход admin, хотсит, ИИ,
редактор, офлайн-PWA). Онлайну БД не нужна — матчи живут в Cloudflare DO.

Настройки проекта при импорте:
- Root Directory: `apps/web`
- Framework Preset: Next.js (определится сам)
- Build Command: `pnpm build` (дефолт)
- Install Command: `pnpm install` (дефолт)

## Порядок деплоя

1. **Vercel**: импорт репо + переменные выше (без DATABASE_URL) → сайт живой.
   Домен: Settings → Domains → `the-real-skirmish` (получится
   `the-real-skirmish.vercel.app`, если имя свободно).
2. **Neon**: neon.tech → New Project → скопировать *pooled* connection string
   → добавить в Vercel как `DATABASE_URL` → локально:
   ```
   pnpm --filter @trs/web db:push    # создать таблицы
   pnpm --filter @trs/web db:seed    # создать admin:QWEzxc123!@#
   ```
   (скрипты запускаются с прод-строкой в apps/web/.env.local)
   → Redeploy в Vercel.
3. **Cloudflare** (онлайн):
   ```
   pnpm --filter @trs/realtime deploy
   pnpm --filter @trs/realtime exec wrangler secret put REALTIME_SECRET
   # вставить то же значение, что и AUTH_SECRET:
   # FE3tN2H8ilEeuZToR2QdD99Hd+hCvqqU2QYZ91iNL0s=
   ```
   Из вывода deploy взять URL воркера → добавить в Vercel как
   `NEXT_PUBLIC_REALTIME_URL` → redeploy.
4. **Telegram** (опционально): BotFather → /setdomain (домен сайта),
   токен в Vercel, меню-кнопка бота → `https://<домен>/tma`.
