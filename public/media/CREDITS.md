# Изображения в public/media

Файлы лежат локально и попадают в сборку (`dist/media/`), внешних ссылок во время работы нет.
Фотографии `merilo-ruler.webp` и `running-track.webp` взяты с Unsplash; ссылки и авторы сохранены ниже. Два новых изображения созданы встроенным инструментом imagegen; задания сохранены в `GENERATION.txt`.

| Файл | Размер | Источник | Автор | Обработка |
|---|---|---|---|---|
| `merilo-ruler.webp` | 458×200, ~20 КБ | https://unsplash.com/photos/a-piece-of-paper-a-pencil-and-a-ruler-on-a-table-ZInLhWJCZTI | Kelly Sikkema | Кадр 458×200 со смещением (1444, 576) из оригинала 2400×1600 — только участок линейки без надписей производителя; лёгкое тёплое тонирование (ffmpeg eq/colorbalance), WebP q86 |
| `running-track.webp` | 768×1296, ~216 КБ | https://unsplash.com/photos/a-red-running-track-with-white-lines-on-it-axCCLfPJGz4 | Artem Horovenko | Кадр 1896×3200 со смещением (252, 0) из оригинала 2400×3200, уменьшение до 768×1296, насыщенность 0.7, яркость −0.05, WebP q66 |
| `merilo-still-life.webp` | 458×200, ~13 КБ | Встроенный imagegen, 28.11.2026 | Сгенерированное изображение | Стальная линейка и оранжевый карандаш на тёмной бумаге; уменьшение до 458×200, WebP q88 |
| `gain-loss-ledger.webp` | 768×1280, ~71 КБ | Встроенный imagegen, 28.11.2026 | Сгенерированное изображение | Открытая тетрадь с двумя колонками и оранжевым карандашом; уменьшение до 768×1280, WebP q82 |

Где используются:
- `merilo-still-life.webp` — обложка встречи «В чём правда, брат?» в библиотеке (`meeting.cover`).
- `gain-loss-ledger.webp` — заголовок секции «Когда плюс становится минусом» (`b3-head.media`, визуал `passage-map`).
- `running-track.webp` — заголовок секции «Куда направлена моя жизнь?» (`b5-head.media`, визуал `passage-map`).
- `merilo-ruler.webp` — прежняя обложка, сохранена для обратной совместимости с ранее созданными копиями встречи.

Изображения подключены в `content/meetings/v-chem-pravda-brat.json` и в существующей сохранённой встрече `data/meetings/v-chem-pravda-brat.json`. Исходный текст, порядок и идентификаторы блоков сохранены. Старые сессии продолжают использовать свою копию встречи; новые получают обновлённые изображения.

Отклонено: фото Declan Sun (i-XdgUWB2JI) — крупные логотипы на карандашах и чертеже.

## Встреча «Новое начало»

| Файл | Размер | Автор и источник | Права и обработка |
|---|---|---|---|
| `rozhdestvo-riga-winter.webp` | 1440×1080 | Lee Vilenski, *Snowed areas of Riga, Latvia (71806)*, 2024. [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Snowed_areas_of_Riga,_Latvia_(71806).jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Уменьшено с сохранением пропорций и перекодировано в WebP. Подготовленный файл распространяется по той же лицензии. |
| `rozhdestvo-bassano-shepherds.webp` | 1120×1463 | Якопо Бассано, *The Annunciation to the Shepherds*, вероятно 1555–1560. National Gallery of Art, Samuel H. Kress Collection, 1939.1.126. [Карточка музея](https://www.nga.gov/artworks/267-annunciation-shepherds) | Музей указывает, что изображение находится в общественном достоянии. Уменьшенная копия через IIIF, перекодирована в WebP. |
| `rozhdestvo-giorgione-nativity.webp` | 960×420 | Джорджоне, *The Adoration of the Shepherds*, 1505–1510. National Gallery of Art, Samuel H. Kress Collection, 1939.1.289. [Карточка музея](https://www.nga.gov/artworks/432-adoration-shepherds) | Музей указывает, что изображение находится в общественном достоянии. Кадр 960×420 с позиции (0, 355) из музейной копии 960×785, перекодирован в WebP. |

Где используются (`content/meetings/radost-rozhdestva.json`):
- `rozhdestvo-riga-winter.webp` — блок `rr1-riga` (вступление), подпись: «Фото Lee Vilenski · CC BY-SA 4.0 · уменьшено, WebP · /media/CREDITS.md».
- `rozhdestvo-bassano-shepherds.webp` — блок `rr2-bassano` перед чтением Лк. 2:10–11.
- `rozhdestvo-giorgione-nativity.webp` — обложка карточки в библиотеке (`meeting.cover`).
