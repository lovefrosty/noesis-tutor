#!/bin/bash
# Build only the two public clients. Run after npm ci in web/.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(node -p "require('./package.json').version")
ipad=Noesis-iPad-$version.zip
desktop=Noesis-Tutor-Web-$version.zip
mkdir -p dist
out="$PWD/dist"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
node -e "if(require('./web/package.json').version !== process.argv[1]) process.exit(1)" "$version"
grep -Fq "displayVersion: \"$version\"" playground/Package.swift
grep -Fq "MARKETING_VERSION = $version;" Noesis.xcodeproj/project.pbxproj
grep -Fq "releases/download/v$version/$ipad" web/src/app.jsx
bash scripts/package-playground.sh "$out/$ipad"
cp web/public/Noesis-Practice.pdf "$out/"
(cd web && npm run build)
mkdir "$stage/Noesis-Tutor-Web"
cp -R web/{dist,server.mjs,payload.mjs,README.md} "$stage/Noesis-Tutor-Web/"
ditto -c -k --norsrc --keepParent "$stage/Noesis-Tutor-Web" "$stage/$desktop"
mv "$stage/$desktop" "$out/"
(cd web && npm run build:pages)
touch web/dist/.nojekyll
(cd dist && shasum -a 256 "$ipad" "$desktop" Noesis-Practice.pdf > SHA256SUMS)
echo "Release files are in dist/. The GitHub Pages site is in web/dist/."
