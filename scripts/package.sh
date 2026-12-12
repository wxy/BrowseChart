#!/bin/sh
set -eu

cd dist
version=$(node -p "require('./manifest.json').version")
archive="BrowseChart-$version.zip"
mkdir -p ../out

# 从空归档写入，重复打包不会沿用旧版文件。
temp=$(mktemp "../out/$archive.XXXXXX")
trap 'rm -f "$temp"' EXIT
zip -qXDr -MM - manifest.json LICENSE THIRD-PARTY-NOTICES.txt README.md \
  docs/README-*.md *.js _locales background content images ocean options whats-new > "$temp"
mv "$temp" "../out/$archive"

cd ../out
shasum -a 256 "$archive" > "$archive.sha256"
echo "out/$archive"
