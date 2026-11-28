# ⏰ Alarma Motivacional

Una alarma especial: a la hora que configures, reproduce **un vídeo motivacional a
pantalla completa y a volumen máximo**. Vive en la **bandeja del sistema** (barra de
menús de macOS) como cualquier otra app, y cuando suena entra en **modo kiosco**: para
apagarla tienes que escribir a mano una frase motivacional, mientras te bombardea con
mensajes para que te levantes y luches por tus objetivos. 💪

## Características

- 🕗 **Hora + días** configurables (repetición por día de la semana).
- 🎬 **Biblioteca de vídeos** en una carpeta tuya: copia los que quieras en
  `~/.config/alarma_motivacional/videos/` y elige cuál suena.
- 🖥️ **Pantalla completa** con el vídeo a tamaño gigante, en bucle.
- 🖥️🖥️ **Multi-monitor**: el vídeo suena en la pantalla principal y **todas las
  demás pantallas se ponen en negro** para que no las uses como vía de escape.
- 🔊 La alarma empieza siempre con la misma sirena de nueve segundos. Después
  alterna al azar un zumbador entrecortado, un claxon bitonal, un timbre metálico
  y una sirena de barridos cortos. Cada ronda cambia de patrón, tono y velocidad.
  Entre rondas hay de 2 a 4 segundos de vídeo, o de silencio si la carpeta está vacía. Suena al volumen
  configurado (100 % por defecto) y restaura el volumen anterior al salir.
- 🧗 **Modo anti-pereza**: trae la app al frente robando el foco, bloquea `Cmd+Q`,
  `Cmd+W`, `Esc` y recupera el foco si intentas cambiar de app (`Cmd+Tab`). Para
  salir hay que **escribir una frase exacta**.
- 💬 **Mensajes motivacionales** aleatorios cada vez que intentas rendirte.
- 🚀 **Inicio automático** al encender el Mac (opcional) para que nunca falle.
- 🗂️ **Solo en la bandeja del sistema**: no ocupa sitio en el Dock ni sale en `Cmd+Tab`.
- ⬆️ **Se actualiza sola** desde las releases de este repositorio, sin App Store.

## Instalar

Descarga el `.dmg` de la [última release](https://github.com/drovoh4k/alarma-motivacional/releases/latest), ábrelo y arrastra
**Alarma Motivacional** a `Aplicaciones`. Va firmada ad-hoc y sin notarizar, así que la
primera vez macOS se quejará: clic derecho → **Abrir**, o

```bash
xattr -dr com.apple.quarantine "/Applications/Alarma Motivacional.app"
```

A partir de ahí la app **se actualiza sola**: comprueba las releases de este repositorio
al arrancar y avisa cuando hay una nueva. También puedes forzarlo desde la bandeja →
**Buscar actualizaciones…**. Las actualizaciones instaladas por la propia app no vuelven
a pasar por Gatekeeper.

## Requisitos

- macOS
- [Node.js](https://nodejs.org/) 18 o superior (probado con Node 25)

## Uso en desarrollo

```bash
npm install      # solo la primera vez
npm start        # genera iconos y abre la app
```

En segundo plano (log y PID en `.run/`):

```bash
npm run app:start
npm run app:stop
```

Al arrancar, la app crea (si no existe) su carpeta de trabajo:

```
~/.config/alarma_motivacional/
  config.json      ajustes (hora, días, volumen, vídeo elegido…)
  videos/          tus vídeos motivacionales
```

Copia ahí tus vídeos —desde el Finder o con `cp`— y pulsa **📂 Abrir carpeta** en la
ventana de configuración si quieres llegar rápido. **Los vídeos no se indexan en
ningún sitio**: la carpeta se lee tal cual al abrir la app (y cada vez que vuelves a
la ventana), así que basta con copiar o borrar archivos para cambiar la biblioteca.

Elige la hora y los días. Cada ajuste se guarda al cambiarlo. Al cerrar la ventana, la app sigue
viva en la barra de menús (icono de despertador). Pulsa **Probar alarma** para verla
en acción sin esperar.

> **Formatos reconocidos:** `.mp4`, `.m4v`, `.webm`, `.ogv` y `.mov`. Los mejores son
> `.mp4` (H.264/AAC) y `.webm`, que es lo que reproduce el motor de Chromium de
> Electron. Cualquier otra extensión en la carpeta se ignora.

## Publicar una versión nueva

No hay que hacer nada a mano: **cada push a `main` construye y publica una release**
([`.github/workflows/build.yml`](.github/workflows/build.yml)).

- La versión es `major.minor` de `package.json` + **el número de commits** como patch
  (`1.0.42`). Solo sube, así que dos builds nunca van hacia atrás. Para saltar de serie,
  cambia el `major.minor` de `package.json`.
- La etiqueta se publica como `drovo-<versión>`; `src/updater.js` saca el número de ahí.
- Cada release lleva dos artefactos: el **`.dmg`** para instalar a mano y el **`.zip`**,
  que es exactamente lo que descarga la app cuando se actualiza sola.
- Build universal (Intel + Apple Silicon), firmada ad-hoc y sin notarizar.

### Construir en local

```bash
npm run dmg                          # universal, igual que el CI
bash scripts/build-mac.sh arm64      # solo Apple Silicon (mucho más rápido)
bash scripts/build-mac.sh x64        # solo Intel
```

Deja los entregables en `dist/release/`:

```
dist/release/
  AlarmaMotivacional-1.0.0-universal.dmg   Instalador
  AlarmaMotivacional-1.0.0-universal.zip   Lo que descarga el updater
```

### Cómo se actualiza la app

`src/updater.js` no usa `electron-updater`. Estas builds van firmadas ad-hoc y
Squirrel.Mac —que es lo que hay debajo de `electron-updater`— rechaza el paquete: valida
que la firma del binario nuevo cumpla el requisito designado del que está corriendo, y
una firma ad-hoc va atada al `cdhash`, que cambia en cada build. Con un Developer ID de
Apple sí se podría cambiar; sin él, el reemplazo va a mano:

1. Consulta `releases/latest` de la GitHub API y compara la versión con `app.getVersion()`.
2. Descarga el `.zip` (el progreso sale al lado del icono de la bandeja).
3. Lo descomprime con `ditto` **en el temporal del usuario**, no dentro de `/Applications`:
   App Management corta la escritura de contenido ejecutable ahí dentro y `ditto` se queda
   a medias justo antes de `Contents/MacOS`. El temporal cae en el mismo volumen APFS, así
   que el bundle ya terminado entra de una pieza con dos `rename`, dejando un `.old` de
   respaldo por si el segundo falla.
4. Relanza la app cuando el proceso viejo ya no existe, para que la instancia nueva no
   pelee con la vieja por el mismo bundle id.

Antes de descargar nada comprueba si macOS deja mover la app instalada, moviéndola y
devolviéndola en el acto: los permisos POSIX dicen que sí aunque App Management diga que
no, así que es la única señal fiable. Si no deja, ofrece el instalador en vez de tragarse
170 MB para acabar en el mismo sitio. Lo mismo si la app se abrió desde el `.dmg`.

## Cómo salir cuando suena (modo difícil)

1. Espera los segundos mínimos configurados (por defecto 10).
2. Pulsa **«Quiero salir»**.
3. Escribe **exactamente** la frase que aparece (no se puede copiar/pegar).
4. Pulsa **Desbloquear**. Si te equivocas, más motivación y a intentarlo de nuevo.

## Estructura del proyecto

```
src/                     Código de la app
  main.js                Proceso principal: bandeja, programador, kiosco, volumen
  preload.js             Puente seguro de comunicación (IPC)
  config.js              Ajustes y vídeos en ~/.config/alarma_motivacional/
  updater.js             Actualizaciones contra las releases de este repositorio
  messages.js            Mensajes y frases motivacionales
  renderer/
    settings.html/js     Ventana de configuración
    alarm.html/js        Ventana de alarma a pantalla completa
    blackout.html        Pantallas secundarias en negro
    styles.css / alarm.css
.github/workflows/
  build.yml              Push a main → build + release automáticas
scripts/                 Herramientas de desarrollo y empaquetado
  generate-icons.js      Genera los iconos (despertador) sin dependencias
  check-syntax.js        Verifica la sintaxis de todo el JS
  build-mac.sh           Construye la .app firmada + .dmg + .zip
  start.sh / stop.sh     Arranca/para la app en segundo plano
tests/                   Pruebas (`npm test` corre las que no piden Electron)
assets/                  Iconos generados + vídeo de ejemplo
build/                   Recursos para electron-builder (generado)
dist/release/            Entregables: .dmg + .zip (generado)
```

## Notas

- Todo (ajustes y vídeos) vive en `~/.config/alarma_motivacional/`. Para llevarte la
  configuración a otro Mac, copia esa carpeta entera.
- El vídeo elegido se guarda en `config.json` solo por su **nombre de archivo**. Si lo
  borras de `videos/`, la app usa el primero que encuentre.
- Puedes cambiar la carpeta con la variable de entorno `ALARMA_CONFIG_DIR` (útil para
  pruebas).
- La app va como *accessory* (`LSUIElement`): sin icono en el Dock, sin `Cmd+Tab` y sin
  barra de menús propia. Todo pasa por el icono de la bandeja. Como efecto secundario,
  los atajos de edición del sistema (`Cmd+V` y compañía) no llegan a los campos de
  texto: en la ventana de la alarma eso viene bien, porque la frase de salida hay que
  escribirla entera.
- Para que la alarma suene, la app debe estar en ejecución. Si quieres que nunca
  falle, marca **«Iniciar al encender el Mac»** en Opciones (desactivado por
  defecto para no tocar la configuración del sistema sin tu permiso).
