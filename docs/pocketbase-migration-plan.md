# Переезд с Firebase на PocketBase

Цель: приложение работает на `https://auto.bluebird.name`, вход, избранное и отзывы хранятся
в PocketBase на нашем сервере Hetzner (`2.29.22.149`). Firebase больше не используется.

## Что сейчас делает Firebase

| Где | Что | Firebase API |
|---|---|---|
| `assets/js/auth.js` | вход по email и паролю, регистрация с именем | `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `updateProfile` |
| `assets/js/auth.js` | вход через Google | `signInWithPopup(GoogleAuthProvider)` |
| `assets/js/auth.js` | состояние входа, кнопки аккаунта, профиль | `onAuthStateChanged` |
| `assets/js/auth.js` | избранное, обновляется на лету | `onSnapshot`, `setDoc`, `deleteDoc` на `users/{uid}/favorites/{carId}` |
| `car-details.html` | отзывы о машине: список, средняя оценка, новый отзыв | `getDocs` + `orderBy`, `addDoc` на `cars/{id}/reviews` |
| `cars.html` | рейтинг на каждой карточке в каталоге | `getDocs` на `cars/{id}/reviews`, **по запросу на каждую машину** |
| `firestore.rules` | правила доступа | — |

## Архитектура

```
auto.bluebird.name (Caddy, HTTPS)
├── /            → статические файлы из /var/www/auto.bluebird.name
├── /api/*       → PocketBase на 127.0.0.1:8090
└── /_/          → закрыт снаружи; админ-панель открываем только через SSH-туннель
```

- Один домен для приложения и API: CORS не нужен, cookies и токены работают без лишних настроек.
- PocketBase работает как служба systemd от системного пользователя `pocketbase`
  (без входа по SSH, без sudo) и слушает только `127.0.0.1`.
- Программа лежит в `/opt/pocketbase/`, данные в `/var/lib/pocketbase/pb_data`.
- Схема базы хранится в репозитории как миграции (`pocketbase/pb_migrations/*.js`),
  поэтому её изменения проходят через git, а не через ручные клики в админ-панели.

## Модель данных

### `users` (встроенная коллекция PocketBase для входа)
- Используем встроенные поля: `email`, `password`, `name`, `avatar`, `verified`.
- Вход: по email и паролю, плюс OAuth2 Google (если подключим, см. «Решения»).
- Правила: каждый пользователь видит и меняет только свою запись.

### `favorites`
| Поле | Тип | Примечание |
|---|---|---|
| `user` | relation → users | обязательное |
| `car_id` | text | ID объявления Encar |
| `title`, `image`, `year`, `price` | text | снимок данных на момент добавления, как сейчас |

- Уникальный индекс по (`user`, `car_id`): одну машину нельзя добавить дважды.
- Правила: читать, создавать и удалять может только владелец
  (`@request.auth.id != "" && user = @request.auth.id`); при создании `user` обязан совпадать с `@request.auth.id`.

### `reviews`
| Поле | Тип | Примечание |
|---|---|---|
| `user` | relation → users | обязательное, задаётся сервером по токену |
| `car_id` | text | ID объявления Encar, с индексом |
| `rating` | number | целое от 1 до 5 |
| `text` | text | от 1 до 2000 символов |

- Правила: читать могут все; создавать могут только вошедшие пользователи и только от своего имени.
  Менять и удалять: никто, кроме админа (как сейчас).
- Имя и аватар автора **не хранятся в отзыве**, а берутся из `users` через `expand=user`.
  Сейчас имя пишет браузер, и любой может подставить чужое имя.
- По желанию: уникальный индекс (`user`, `car_id`), один отзыв на машину от человека.

### `car_ratings` (view-коллекция, только для чтения)
```sql
SELECT car_id AS id, COUNT(*) AS count, ROUND(AVG(rating), 1) AS avg
FROM reviews GROUP BY car_id
```
- Каталог получает рейтинги всех машин на странице **одним запросом**
  (`filter: id ?= "1" || id ?= "2" ...`) вместо отдельного запроса на каждую карточку.

## Изменения в коде

1. **PocketBase JS SDK.** Кладём `pocketbase.es.mjs` в `assets/js/vendor/`, без сборщика и CDN.
2. **Новый `assets/js/backend.js`**, единый модуль доступа к данным:
   `pb = new PocketBase("/")`, плюс функции `signIn`, `signUp`, `signInWithGoogle`, `signOut`,
   `onAuthChange`, `subscribeFavorites`, `toggleFavorite`, `listReviews`, `addReview`, `getRatings`.
   Страницы работают только через него, детали PocketBase не расползаются по HTML.
3. **`assets/js/auth.js`:** заменить импорт Firebase на `backend.js`, логика интерфейса остаётся.
   - `onAuthStateChanged` → `pb.authStore.onChange` + проверка токена при загрузке (`authRefresh`).
   - `onSnapshot` → первичная загрузка + `pb.collection("favorites").subscribe("*")` (realtime).
   - `user.uid` / `displayName` / `photoURL` → `record.id` / `name` / ссылка на `avatar`.
   - Ошибки входа показывать человеческим текстом на EN и AR, а не `error.message`.
4. **`car-details.html`:** отзывы через `backend.listReviews(carId)` с `expand=user` и `sort=-created`,
   новый отзыв через `backend.addReview`.
5. **`cars.html`:** один вызов `backend.getRatings(ids)` после отрисовки страницы каталога.
6. **Исправить XSS** в `car-details.html`: имя автора отзыва вставляется через `innerHTML`.
   Перейти на `textContent`.
7. Удалить `firebase.json` и `firestore.rules`, добавить `pocketbase/pb_migrations/`.

## Сервер

1. Установить PocketBase (последняя стабильная версия, проверить контрольную сумму), создать пользователя `pocketbase`
   и папки, написать unit-файл systemd с ограничениями (`NoNewPrivileges`, `ProtectSystem=strict`,
   `ReadWritePaths=/var/lib/pocketbase`).
2. Применить миграции из репозитория и создать суперпользователя (пароль задаёт владелец через туннель).
3. Caddy: блок `auto.bluebird.name` (статика, `reverse_proxy /api/*`, заблокировать `/_/*`) и
   `www.auto.bluebird.name` не делаем, лишний.
4. Настройки PocketBase:
   - SMTP: `smtp.zoho.com:587`, STARTTLS, от имени `no-reply@bluebird.name`
     (письма подтверждения email и сброса пароля);
   - адрес приложения `https://auto.bluebird.name`, имя отправителя «Blue Bird»;
   - ограничение частоты запросов (встроенный rate limit) на `/api/collections/users/auth-*`
     и на создание отзывов;
   - встроенные резервные копии: ежедневно, хранить 7 штук.
5. Копировать резервные копии за пределы сервера (Hetzner Storage Box или другое хранилище, решим отдельно).

## Порядок работ

| # | Шаг | Кто | Результат |
|---|---|---|---|
| 1 | DNS: `A auto → 2.29.22.149` | вы | ✅ домен указывает на сервер |
| 2 | Выложить текущее приложение на `auto.bluebird.name` | я | каталог работает; вход пока нет (Firebase не знает домен) |
| 3 | Установить PocketBase, применить схему, настроить Caddy | я | `/api/health` отвечает |
| 4 | Ветка `feat/pocketbase`: `backend.js`, переписать `auth.js`, `cars.html`, `car-details.html` | я | всё работает локально с PocketBase |
| 5 | Проверка: регистрация, вход, выход, избранное на двух вкладках, отзыв, рейтинг в каталоге, AR/EN | я | список проверок с результатами |
| 6 | Создать `no-reply@bluebird.name` в Zoho, ввести пароль SMTP в PocketBase | вы | письма о сбросе пароля доходят |
| 7 | Google OAuth: Client ID и Secret, redirect `https://auto.bluebird.name/api/oauth2-redirect` | вы | работает кнопка «Войти через Google» |
| 8 | Pull request, ваш просмотр, слияние, выкладка | вместе | новая версия на `auto.bluebird.name` |
| 9 | Отключить GitHub Pages и удалить проект Firebase | вы | одна копия сайта, Firebase не используется |

## Решения, которые нужны от вас

1. **Вход через Google:** оставляем (нужен OAuth-клиент в Google Cloud) или пока только email и пароль?
2. **Данные из Firebase:** начинаем с чистой базы или переносим пользователей и отзывы (нужен доступ к Firebase Console)?
3. **Один отзыв на машину от человека:** да или нет?
4. **Автовыкладка:** GitHub Actions по push в `main` (нужен отдельный пользователь на сервере для деплоя)
   или пока вручную?

## Риски

- **Encar API неофициальный.** Если Encar его закроет или изменит, каталог перестанет работать независимо от бэкенда.
  Позже можно сделать кэширующий прокси на нашем сервере.
- **Пароли пользователей Firebase.** Перенести их можно только вместе с параметрами хеширования из Firebase.
  Иначе после переезда пользователям придётся сбросить пароль.
- **Один сервер.** Лендинг, портфолио и приложение работают на одной машине. Резервные копии вне сервера обязательны.
