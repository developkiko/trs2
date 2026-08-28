# Архитектура

## Стек и тулчейн

| Слой | Технологии |
|---|---|
| Монорепо | pnpm workspaces, turborepo, TypeScript 5.8 strict |
| Веб-клиент | Next.js 15 (App Router), React 19, zustand, CSS без фреймворков (`globals.css`) |
| Стиль/иконки | пиксель-арт из оригинала; фэнтези-иконки вендорены в `apps/web/src/components/icons.tsx` (game-icons, CC BY 3.0) |
| PWA | serwist (`src/app/sw.ts` → `public/sw.js`), отключён в dev |
| БД | Neon Postgres + Drizzle ORM (`src/db`), миграции `drizzle-kit push` |
| Auth | Auth.js (credentials), опц. Telegram Login Widget + Mini App (`/tma`) |
| Realtime | Cloudflare Worker + Durable Objects, WebSocket, HMAC-токены |
| Тесты | vitest (`packages/engine`), e2e-скрипт `apps/realtime/e2e-lobby.cjs` |
| Деплой | веб — Vercel (git-push → автодеплой), воркер — `wrangler deploy` вручную |

## Поток данных (коротко)

```
.aem/.json карты + tiles0.prop + *.unit  →  packages/engine (парсеры, io/parsers.ts)
                                        →  GameEngine (чистое состояние)
                                        →  apps/web gameStore (zustand) ←→ CanvasRenderer
                                        →  apps/realtime MatchRoom (серверная копия движка)
```

- Локальная игра: движок в браузере, стор держит view-юниты (анимация) поверх engine-юнитов.
- Онлайн: движок живёт в `MatchRoom` (DO), клиент получает wire-снапшоты (`snapshotToWire` /
  `wireToSnapshot` в `packages/shared`) и строит зеркало; интенты `{t:'intent', kind, ...}`.
- Воркер бандлит `@trs/engine` напрямую (workspace) — правила там те же, что в тестах.

## Модули

### apps/web (`src/`)
- `app/` — роуты Next: `page.tsx` (загрузчик+переключатель экранов), `api/*` (auth, admin, maps,
  profile (+avatar), friends, users/search, matches (+report), realtime/token, telegram, health),
  `tma/` (Telegram Mini App).
- `components/` — экраны: `LoginScreen`, `MainMenu`, `SetupScreen` (сетап боя + сейвы),
  `OnlineScreen` (лобби), `SupportScreen` (поддержать проект), `GameScreen` (канвас + инпут), `Hud`, `ActionPanel` (действия+инфо-строки),
  `BuyModal`, `UnitInfoModal`/`TileInfoModal`, `GameMenuModal`, `VictoryOverlay`,
  `EditorScreen`, `AdminScreen`, `MenuScreens` (настройки/профиль+аватар), `FriendsPanel`
  (друзья/заявки/поиск), `icons.tsx`.
- `lib/gameStore.ts` — **главный zustand-стор** (~1.8k строк: сессия, сетап, локальный матч,
  онлайн-сессия, сейвы, настройки, интенты). Кандидат на разбиение (см. STATUS).
- `lib/saves.ts`, `lib/realtimeWs.ts`, `lib/social.ts` (friendships+avatar, ленивая схема), `lib/site-settings.ts` (runtime-рубильники, напр. telegramAuth), `lib/supporters.ts` (донаты/статус поддержавшего/баланс, ленивая схема),
  `lib/editorStore.ts`, `lib/sound.ts` — выделенные модули.
- `db/` — схема Drizzle (users, cloud maps, matches, userStats, adminAudit, friendships).
- Инпут канваса: ЛКМ — выбор/ход/покупка в замке, ПКМ — инспект юнита / **отмена сетки и отката хода**,
  dbl-tap — завершить ход юнита, wheel/pinch — зум, drag — панорама.

### packages/engine
- `core/game.ts` — GameEngine: ходы, бой, покупки, экономика, победа, snapshot-восстановление.
- `core/movement.ts` — стоимости тайлов + Дейкстра (проходимость: свои сквозные, враги блокируют
  наземных; летающие/плавающие проходят над врагами; посадка на любой юнит запрещена).
- `core/rng.ts`, `ai/ai.ts` — детерминированный ГПСЧ и ИИ хода.
- `io/parsers.ts` — `.aem`/`.json` карты, `tiles0.prop`, `*.unit`, **remapTile зданий**.
- `tests/` — 86 тестов; `movement.test.ts` + `movelab.test.ts` пинируют правила оригинала.

### packages/renderer
- `CanvasRenderer.ts` — тайлы 24px, castletop-«шапки» замкам (включая нейтральные, тайл 99),
  нормализация legacy- id 38–46, юниты с 2-кадровой idle-анимацией, диски хода (alpha.png),
  атак-оверлей, эффекты; фон за картой: плоский снег (`#f4f4e6` + шахматка).
- `AssetManager.ts` — загрузка арта/карт/метаданных, `getMapList()`.

### apps/realtime
- `index.ts` — роутер: `POST /lobbies`, `GET /lobbies`, `GET /ws/room/:id?token=`.
- `lobby.ts` — `LobbyDO`: глобальный список лобби, TTL 15 мин (ждущие) / 6 ч (идёт матч).
- `match-room.ts` — `MatchRoom`: фазы lobby/running/finished; интенты
  `move|attack|siege|buy|capture|repairRuin|healAlly|repairSelf|raiseSkeleton|wait|endTurn|cancelMove`;
  пер-юнитные таймеры + автоход (alarm), ping/pong, heartbeat лобби раз в минуту.
  **Хост вышел в фазе lobby → лобби удаляется** (`{t:'closed', reason:'host-left'}` всем).
  Сокет-идентичность переживает гибернацию (`serializeAttachment`).
- `data.ts` + `data/game-data.json` — бандл карт/юнит-статов для воркера (генерируется, не руками).

## Ассеты и системы id

- Арт извлечён из jar оригинала (`AE2RM/jar/2.5/AncientEmpiresIIRM.jar`, `res/`) — пиксельно идентичен.
- `tiles0.prop`: `TypeDef <тип> <шаги> <защита> <bg> <fg>` и `TileDef <тайл> <тип> <мини>`.
  Типы: 0 дорога, 1 трава, 2 лес, 3 холм, 4 гора, 5 вода, 6 мост, 7 деревня/руины, 8 строения,
  9 замок, 10 вулкан, 11 снег.
- Карты: `.aem` (бинарный, column-major) и `.json` (экспорт, column-major, «сырые» id).
  При загрузке транспонируются в row-major + `remapTile`: `38→99` (нейтр. замок),
  `39..46→100..107` (замки/деревни фракций). Юниты в `.aem` — фракции 0-based → +1.
- Тайлы 40/42/44/46 — «?»-заглушки оригинала: после ремапа на экран не попадают,
  рендерер дополнительно нормализует их на входе (защита от старых сейвов/снапшотов).
- Карта для проверки правил: **s12 «Move Lab»** (генератор `apps/web/scripts/gen-movelab.cjs`,
  семантику пинят тесты `movelab.test.ts`). Не в бандле воркера — только офлайн/хотсит.

## Деплой и окружение

- **Vercel** проект `trs2-web` (команда developkiko-hobby), автодеплой с `main` репо `developkiko/trs2`.
  SSO/Vercel-Authentication **отключены** — публичный доступ. Env — см. `DEPLOY.md`
  (`AUTH_SECRET`, `DATABASE_URL`, `NEXT_PUBLIC_REALTIME_URL`, TELEGRAM_*).
  Без `DATABASE_URL` — демо-режим (гостевой вход, всё офлайн).
- **Cloudflare Worker** `the-real-skirmish-realtime` (аккаунт подключён; на этой машине wrangler
  залогинен). Секрет `REALTIME_SECRET` = `AUTH_SECRET` веба (ставится через `wrangler secret put`).
  URL воркера зашит как фолбэк в `gameStore.realtimeUrl()`; прод-значение — в env.
- Легаси: Vercel-проект `the-real-skirmish` и репо `developkiko/the-real-skirmish` устарели
  (первая попытка на Vite); воркер носит их имя — переименование пока отложено (см. STATUS).
