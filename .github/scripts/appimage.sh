#!/usr/bin/env bash
# Packages the Linux archive that mygo builds as an AppImage, with the same
# files that install.sh installs. The app finds GTK and WebKitGTK on the
# system at run time, as from the .deb, so the AppImage carries no
# libraries. mygo turns its updater off inside an AppImage (APPIMAGE is
# set); the embedded update information lets AppImageUpdate and launchers
# such as Gear Lever update it from the .zsync published beside it.
#
#   appimage.sh <gotify-desktop-VERSION-linux-amd64.tar.gz> <output.AppImage>
#
# Needs curl, tar and sha256sum on x86_64. Writes <output>.zsync too.
# appimagetool takes the version for the desktop entry from VERSION.
set -euo pipefail

if [ $# -ne 2 ]; then
	echo "Usage: appimage.sh <linux-amd64 archive> <output.AppImage>" >&2
	exit 2
fi
archive=$(realpath -e "$1")
mkdir -p "$(dirname "$2")"
output=$(realpath "$2")

# appimagetool 1.9.1 and type2-runtime 20251108, pinned by checksum.
tool_url=https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage
tool_sha256=ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0
runtime_url=https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64
runtime_sha256=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d
# Releases name it Gotify-Desktop-<version>-linux-x86_64.AppImage.
update_info='gh-releases-zsync|RedwindA|gotify-desktop|latest|Gotify-Desktop-*-linux-x86_64.AppImage.zsync'

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

curl -fsSL --proto '=https' --proto-redir '=https' --retry 3 --retry-all-errors -o appimagetool "$tool_url"
curl -fsSL --proto '=https' --proto-redir '=https' --retry 3 --retry-all-errors -o runtime "$runtime_url"
sha256sum -c --strict --quiet - <<EOF
$tool_sha256  appimagetool
$runtime_sha256  runtime
EOF
chmod +x appimagetool

mkdir AppDir
tar -xzf "$archive" -C AppDir
# The archive's entry, icon and executable sit at its root, where an AppDir
# wants them: AppRun starts the executable beside its resources.
if [ ! -x AppDir/gotify-desktop ]; then
	echo "appimage.sh: $1 has no gotify-desktop executable at its root" >&2
	exit 1
fi
ln -s gotify-desktop AppDir/AppRun
# The list of files the updater replaces: an AppImage does not update in place.
rm -f AppDir/.mygo-files

# The extracted tool runs without FUSE, which CI runners do not have. It
# writes the .zsync into the current directory: the output's.
cd "$(dirname "$output")"
ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 "$work/appimagetool" --no-appstream \
	--runtime-file "$work/runtime" -u "$update_info" "$work/AppDir" "$output"
test -s "$output.zsync"
