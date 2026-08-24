#!/usr/bin/env bash
# Construye la .app, la firma ad-hoc y empaqueta el .dmg (instalación a mano) y el
# .zip (lo que descarga la propia app al actualizarse). Lo usan igual el CI y tú.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

NAME="Alarma Motivacional"
ARCH="${1:-universal}"
case "$ARCH" in
  universal|arm64|x64) ;;
  aarch64) ARCH=arm64 ;;
  x86_64)  ARCH=x64 ;;
  *) echo "Arquitectura no soportada: $ARCH (usa universal, arm64 o x64)"; exit 1 ;;
esac

VERSION="$(node -p "require('./package.json').version")"
OUT="$ROOT_DIR/dist/release"
BASENAME="AlarmaMotivacional-$VERSION-$ARCH"

[[ -d node_modules ]] || npm ci

echo "==> Generando iconos"
npm run icons

rm -rf "$ROOT_DIR/dist"

echo "==> Empaquetando la app ($ARCH)"
# Solo el bundle: el .dmg y el .zip los hacemos abajo para controlar la firma.
CSC_IDENTITY_AUTO_DISCOVERY=false \
  npx electron-builder --mac dir "--$ARCH" --publish never

APP="$(find "$ROOT_DIR/dist" -maxdepth 2 -name "$NAME.app" -print -quit)"
[[ -n "$APP" ]] || { echo "electron-builder no ha dejado ninguna .app"; exit 1; }

# Firma ad-hoc. No es cosmética: en Apple Silicon un binario sin firmar ni siquiera
# arranca, y electron-builder no firma nada cuando `mac.identity` es null.
echo "==> Firmando ad-hoc"
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
lipo -archs "$APP/Contents/MacOS/$NAME"

mkdir -p "$OUT"

echo "==> Creando el .zip"
ditto -c -k --keepParent "$APP" "$OUT/$BASENAME.zip"

echo "==> Creando el .dmg"
STAGING="$ROOT_DIR/dist/dmg-staging"
rm -rf "$STAGING"
mkdir -p "$STAGING"
# ditto y no cp -R: cp se deja atributos extendidos por el camino y rompe la firma.
ditto "$APP" "$STAGING/$NAME.app"
ln -s /Applications "$STAGING/Applications"
hdiutil create \
  -volname "$NAME $VERSION" \
  -srcfolder "$STAGING" \
  -ov -format UDZO \
  "$OUT/$BASENAME.dmg" >/dev/null
rm -rf "$STAGING"

# Quita la cuarentena del artefacto local para no pelearte con Gatekeeper al probarlo.
xattr -dr com.apple.quarantine "$OUT/$BASENAME.dmg" 2>/dev/null || true

echo
ls -lh "$OUT"
echo
echo "Instalar: abre $OUT/$BASENAME.dmg y arrastra «${NAME}» a Aplicaciones."
