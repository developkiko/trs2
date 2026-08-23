# The Real Skirmish — Setup (Neon + Vercel + local dev)

## Local dev without a database (fallback mode)

Приложение работает полностью без `DATABASE_URL`: вход — демо-режим
(`admin:QWEzxc123!@#` или любой логин), карты — localStorage. Все фичи M0–M3 доступны.

## Подключение Neon (реальные аккаунты, облако карт)

1. Создай проект на https://neon.tech (free tier: 0.5 GB, ~190 compute-часов/мес).
2. Скопируй **pooled** connection string (`postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require`).
3. `apps/web/.env.local`:
   ```
   DATABASE_URL=postgresql://...pooler...?sslmode=require
   AUTH_SECRET=<openssl rand -base64 32>
   ADMIN_USERNAME=admin
   ADMIN_PASSWORD=QWEzxc123!@#
   ```
4. Схема и сид:
   ```
   pnpm --filter @trs/web db:push     # создать таблицы в Neon
   pnpm --filter @trs/web db:seed     # создать admin:QWEzxc123!@# (role=admin)
   ```
5. `pnpm dev` — на экране логина появится настоящая форма (вход/регистрация).

## Деплой на Vercel

1. Запушь репо в GitHub, импортируй в Vercel (root: `apps/web`, framework: Next.js,
   install command `pnpm install`, build `pnpm --filter @trs/web build`).
2. Environment Variables: `DATABASE_URL`, `AUTH_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`.
   Домен: `the-real-skirmish.vercel.app` (Settings → Domains).
3. После первого деплоя прогони сид один раз локально против прод-строки Neon
   (`db:push` + `db:seed`).

## Scripts

- `pnpm --filter @trs/web db:push` — применить схему (drizzle-kit push)
- `pnpm --filter @trs/web db:generate` — сгенерировать миграции в `drizzle/`
- `pnpm --filter @trs/web db:seed` — создать/обновить админа

## Музыка (оригинальные MIDI)

Звуковые эффекты синтезируются WebAudio и работают без файлов. Фоновая музыка
подхватывается автоматически из `apps/web/public/assets/audio/music/`:

```
main_theme.ogg  battle_good.ogg  battle_bad.ogg  victory.ogg  gameover.ogg  game_complete.ogg
```

Оригинальный `AncientEmpiresIIRM.jar` в этой копии повреждён (бинарные данные
пропущены через lossy-кодировку), поэтому MIDI извлечь не удалось. Когда
появится чистый jar / файлы `.mid`:

```
# Windows (choco install fluidsynth ffmpeg; нужен soundfont, напр. GeneralUser GS)
fluidsynth -ni -F main_theme.wav -r 44100 GeneralUser.sf2 main_theme.mid
ffmpeg -i main_theme.wav -c:a libvorbis -q:a 4 main_theme.ogg
```

Положи OGG-файлы в `public/assets/audio/music/` — никакой код менять не нужно.
