#!/bin/sh
# Builds build/mockingblood so that it runs on every Linux with glibc 2.34 or newer, and on processors from before 2013.
#
# Blood asks the linker for compact address tables (DT_RELR), which need glibc 2.36, and so not Ubuntu 22.04 (2.35).
# The compiler that Blood calls is therefore a small script, which calls clang and turns them off again.
#
# Needs Blood, clang 16 or newer, lld and readelf.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
clang=$(command -v "${BLOOD_CC:-clang}") || { echo "clang was not found." >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cat > "$work/clang" <<END
#!/bin/sh
for option; do [ "\$option" = -c ] && exec "$clang" "\$@"; done
exec "$clang" "\$@" -Wl,-z,nopack-relative-relocs
END
chmod +x "$work/clang"

mkdir -p "$root/build"
cd "$root/app"
BLOOD_CC="$work/clang" BLOOD_CPU=generic blood build --release -o ../build/mockingblood

needs=$(readelf -V "$root/build/mockingblood" | grep -oE 'GLIBC_[A-Z0-9_.]+' | sort -uV)
newest=$(printf '%s\nGLIBC_2.34\n' "$needs" | sort -V | tail -n 1)
if [ "$newest" != GLIBC_2.34 ]; then echo "The program needs a newer glibc than 2.34: $newest" >&2; exit 1; fi
echo "It runs with glibc 2.34 and newer."
