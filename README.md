# discord-purge-bot

Limpieza segura de Discord con discord.js v14. Todo borrado pasa por **vista previa + código de confirmación**.

## Puesta en marcha
1. `npm install`
2. Copia `.env.example` a `.env` y pon `DISCORD_BOT_TOKEN`.
3. Invita el bot (Developer Portal → OAuth2 → URL Generator → scope `bot`) con: Ver canales, Leer historial, Gestionar mensajes, Gestionar hilos (foros) y Gestionar canales (nuke).
4. Si el canal es privado, añade el rol del bot en los permisos del canal.
5. `--contains` requiere activar *Message Content Intent* (Bot → Privileged Gateway Intents).

## Comandos
| Comando | Qué hace |
|---|---|
| `npm run preview -- --channel-id ID [--contains x] [--max-scan N] [--include-pinned]` | Vista previa de mensajes y código `PURGE-…` |
| `npm run purge -- --channel-id ID --confirm "PURGE-…"` | Borra exactamente lo de la vista previa (reanudable) |
| `npm run clear-replies` | Foros de `targets.json`: borra las respuestas de cada publicación y conserva foro, publicación y primer mensaje |
| `npm run forum -- --channel-id ID` | Borra las publicaciones (hilos) de un foro |
| `npm run forum-all -- --guild-id ID` | Igual, para todos los foros del servidor |
| `npm run targets` | Borra publicaciones de `forums` y mensajes de `channels` en `targets.json` |
| `npm run nuke -- --channel-id ID` | Clona el canal vacío (y con `--delete-old` borra el original) |

Los comandos de borrado sin `--confirm` solo muestran la vista previa y el código.

## Caso foros de rol (conservar publicación, borrar respuestas)
```json
{
  "forums": ["ID_FORO_1", "ID_FORO_2"],
  "channels": ["ID_CANAL_TEXTO_1"],
  "includePinned": false
}
```
```bash
npm run clear-replies -- --only-forum ID_FORO_1     # prueba con un foro (o --only-channel ID)
npm run clear-replies
npm run clear-replies -- --confirm "CLEAR-XXXXXXXX"
```
`clear-replies` procesa foros y canales en una sola pasada: en los foros borra las respuestas y conserva el primer mensaje de cada publicación (mismo ID que el hilo, nunca se toca); en `channels` vacía los mensajes del canal de texto y conserva el canal.
Atención: `npm run targets` interpreta `forums` de otra forma (borra las publicaciones enteras). Para el caso de rol usa siempre `clear-replies`.
Para ir más rápido: `--concurrency 6` (por defecto 4, máximo 8).

El borrado no se puede deshacer. No subas `.env` ni el token a ningún repositorio.
