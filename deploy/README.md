# Продакшн: https://vstrecha.achimari.top

Сервер `206.81.29.175` (тот же, где NoOr, linway, TeaWeb). Вручную не деплоим — **push в `main`**.

```
push → GitHub Actions: check, unit, audit, build, E2E → tar релиза по SSH
     → /usr/local/sbin/vstrecha-deploy: проверка → копия data/ → rsync → перезапуск контейнера
```

| Где | Что |
|---|---|
| `/opt/vstrecha/current` | релиз (dist, server, shared, content, node_modules), монтируется только для чтения |
| `/opt/vstrecha/data` | встречи, сессии, загрузки — **не трогается деплоем** |
| `/opt/vstrecha/backups` | копия `data/` перед каждым деплоем, последние 5 |
| `/opt/vstrecha/.env` | `LEADER_PASSWORD` (600) |
| контейнер `vstrecha` | `node:24-bookworm-slim`, `127.0.0.1:3003`, 192 МБ |

Файлы в этой папке — копии того, что стоит на сервере: `compose.yml`, `vstrecha-deploy`, блок `Caddyfile`. Меняете их здесь — меняйте и на сервере.

## Частые действия

```bash
# Пароль ведущего
ssh -i ~/.ssh/id_ed25519 root@206.81.29.175 'cat /opt/vstrecha/.env'

# Логи и перезапуск
ssh -i ~/.ssh/id_ed25519 root@206.81.29.175 'docker logs --tail 50 vstrecha'
ssh -i ~/.ssh/id_ed25519 root@206.81.29.175 'cd /opt/vstrecha && docker compose --project-name vstrecha up -d --force-recreate'

# Восстановить data/ из копии (остановив контейнер)
ssh -i ~/.ssh/id_ed25519 root@206.81.29.175 'cd /opt/vstrecha && ls backups/'
```

Откат кода — `git revert` и push. Повторить деплой без изменений — Actions → Deploy → Run workflow.

## Важно

- Новая встреча из `content/meetings/` попадает в `data/` только при **первом** появлении её id. Правки уже существующей встречи — через редактор на сайте.
- Вход ведущего ограничен 5 попытками в минуту. За Caddy все запросы приходят с одного адреса, поэтому лимит общий для всех.
- Cookie ведущего с флагом `Secure`, потому что `PUBLIC_URL` начинается с https.
