# The Real Skirmish (trs2) — документация для агентов

Порт Ancient Empires II (J2ME, 2005) на веб: пошаговая стратегия на сетке 24×24,
хотсит + онлайн. Монорепо `pnpm workspaces` + `turbo`. **Читай секцию «Карта репо»,
потом нужный док из `docs/` — не сканируй весь репо.**

## Карта репо

| Путь | Что это | Док |
|---|---|---|
| `apps/web` | Next.js 15 (App Router) — вся игра-клиент | `docs/ARCHITECTURE.md` |
| `apps/realtime` | Cloudflare Worker: `LobbyDO` + `MatchRoom` (Durable Objects) | `docs/ARCHITECTURE.md` §Realtime |
| `packages/engine` | Чистый геймплейный движок (без DOM) + тесты vitest | `docs/GAME-RULES.md` |
| `packages/renderer` | CanvasRenderer + AssetManager (канвас 24px/тайл) | `docs/ARCHITECTURE.md` §Renderer |
| `packages/shared` | Константы, парсеры, локализация, wire-типы | — |
| `AE2RM/` | **Эталон**: декомпилированный J2ME-исходник + jar оригинала (не трогать) | `docs/GAME-RULES.md` |
| `apps/web/public/assets` | Арт/карты/метаданные из jar оригинала | `docs/ARCHITECTURE.md` §Ассеты |
| `docs/` | ARCHITECTURE / GAME-RULES / STATUS | — |
| `PLAN.md`, `DEPLOY.md` | Историч. план проекта и env-переменные | env смотреть там |
## Команды (Git Bash, Windows)

```bash
# дев-сервер (медленный первый запуск: прекомпиляция, ждать "Ready" + ассеты)
cd apps/web && CI=true npx -y pnpm@11.19.0 exec next dev -p 3210

# тесты движка (86 шт., главный регресс-сет)
cd packages/engine && npx vitest run

# тайпчек всего
cd apps/web && npx tsc --noEmit   # + packages/*, apps/realtime — так же

# деплой веба: git push origin main → Vercel сам (репо developkiko/trs2)
# деплой воркера: ВРУЧНУЮ (git-push его НЕ деплоит!)
cd apps/realtime && CI=true WRANGLER_SEND_METRICS=false npx -y pnpm@11.19.0 exec wrangler deploy
# wrangler уже залогинен на этой машине; если сбился — `wrangler login` (браузер откроется сам)

# перегенерить тестовую карту Move Lab
node apps/web/scripts/gen-movelab.cjs   # + прогнать packages/engine tests (movelab.test.ts)

# e2e лобби (локальный wrangler dev): см. apps/realtime/e2e-lobby.cjs
```

## Критические особенности (не наступать)

- **pnpm**: `node_modules` собран pnpm **11.19.0** (не 10-м из `packageManager`). На этой машине
  ставить пакеты: `CI=true npx -y pnpm@11.19.0 --filter <pkg> add ...`. Запуск `pnpm install`
  другой мажор-версией захочет purge всего `node_modules`.
- **Идентификация юнитов/тилов — см. `docs/GAME-RULES.md` §Тайлы**. Коротко: карта хранит id тайлов
  0–47 + здания 99/100–111; «сырые» id 38–46 (оригинал) нормализуются при загрузке и в рендере.
  Тайлы 40/42/44/46 — это «?»-плейсхолдеры оригинала, в игре их быть НЕ должно.
- **Движок = истина правил.** Правила сверены с декомпилом (`AE2RM/src/AEIIRM_src.zip`,
  `Unit.getRequiredSteps`, `TERRAIN_STEPS_REQUIRED`). Любое изменение геймплея — тестом в
  `packages/engine/tests` (78+ тестов + movelab).
- **Воркер не автодеплоится.** Забыл `wrangler deploy` → в проде старый онлайн-код при новом вебе.
- **Vercel SSO-защита отключена** (публичная игра) — не включать обратно.
- **PWA service worker** (serwist) прекэширует всё: после странных состояний юзера лечится жёстким
  Ctrl+Shift+R. В `/public` не должно быть битых ссылок из manifest (прекэш падает на 404).
- **Дебаг в браузере**: `window.__trs` (zustand-стор, read-only) и `window.__renderer` (камера).
- Язык интерфейса RU/EN (`packages/shared/src/localization.ts`), дефолт RU.
- **Соц-схема без миграций**: `lib/social.ts` лениво создаёт `friendships` и колонку `users.avatar`
  (raw SQL). `avatar` НЕ добавлен в drizzle schema.ts специально — иначе полные select-ы в auth
  упадут до создания колонки. Читай/пиши аватар только через хелперы `getAvatar`/`setAvatar`.
- **После КАЖДОГО изменения: коммит + пуш + обновить этот файл и `docs/STATUS.md`.** Так задано
  владельцем проекта — не заканчивать работу без этого.

## Статус

Готово / не сделано / ждёт фиксов — `docs/STATUS.md` (обновляй при больших изменениях).
