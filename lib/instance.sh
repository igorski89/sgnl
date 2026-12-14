# Sourced by shell scripts (at the top, before they read their arguments): the instance values as exported SGNL_*
# variables. The instance must be chosen with a leading --instance <name> (removed from the script's arguments
# here), never a default or an environment variable; only a calling SGNL tool passes it on (lib/instance.py).
_sgnl_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
_sgnl_name=
if [[ ${1:-} == --instance=* ]]; then _sgnl_name=${1#--instance=}; shift
elif [[ ${1:-} == --instance ]]; then
  [[ $# -ge 2 ]] || { echo "sgnl: --instance needs a name" >&2; exit 1; }
  _sgnl_name=$2; shift 2
fi
_sgnl_exports=$(python3 "$_sgnl_root/lib/instance.py" --resolve "$_sgnl_name") || exit 1
eval "$_sgnl_exports"
_sgnl_dir=$SGNL_INSTANCE_DIR _sgnl_apps=$SGNL_APPS _sgnl_host=${SGNL_HOST:-}
[[ $_sgnl_dir == /* ]] || _sgnl_dir=$_sgnl_root/$_sgnl_dir
set -a
# shellcheck disable=SC1090,SC1091
source "$_sgnl_dir/sgnl.env"
if [[ ${SGNL_ENV:-} == dev ]]; then SGNL_HOST=$_sgnl_host; fi   # the VM chosen with SGNL_DEV_NAME
SGNL_APPS=$_sgnl_apps   # checked and in order (lib/instance.py), not the file's own spelling
set +a
unset _sgnl_root _sgnl_name _sgnl_exports _sgnl_dir _sgnl_apps _sgnl_host
# has_app <app>: does this instance run it? (SGNL_APPS in its sgnl.env; not set = every app)
has_app() { [[ " $SGNL_APPS " == *" $1 "* ]]; }
# tar flags for uploads: macOS's tar would add ._ files; GNU tar doesn't know these flags.
if tar --version 2>/dev/null | grep -q bsdtar; then SGNL_TAR_FLAGS=(--no-xattrs --no-mac-metadata); else SGNL_TAR_FLAGS=(--no-xattrs); fi
