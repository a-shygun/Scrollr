from pathlib import Path

from django.conf import settings


def resolve_media_path(path):
    requested = Path(path).expanduser().resolve()
    host_root = settings.HOST_MEDIA_ROOT
    if host_root:
        host_root = Path(host_root).expanduser().resolve()
        if requested == host_root or requested.is_relative_to(host_root):
            container_root = Path(settings.HOST_MEDIA_CONTAINER_ROOT)
            return (container_root / requested.relative_to(host_root)).resolve()
    return requested


def _saved_media_path():
    try:
        path = settings.MEDIA_SUBPATH_PATH.read_text(encoding="utf-8").strip()
    except OSError:
        path = ""
    return Path(path or settings.DEFAULT_MEDIA_PATH).expanduser()


def get_media_path():
    return resolve_media_path(_saved_media_path())


def get_media_path_label():
    return str(_saved_media_path())
