from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
import json

from scrollr.models import LibraryFolder, Post
from scrollr.media_paths import get_media_path

VIDEO_EXTENSIONS = {".mp4", ".m4v", ".webm", ".mov", ".mkv", ".avi"}
MEDIA_EXTENSIONS = VIDEO_EXTENSIONS | {".jpg", ".jpeg", ".png", ".webp", ".gif"}


def video_description(file):
    """Read the description stored by common downloaders or media containers."""
    info_file = file.with_suffix(".info.json")
    if info_file.is_file():
        try:
            description = json.loads(info_file.read_text(encoding="utf-8")).get("description")
            if isinstance(description, str):
                return description
        except (OSError, json.JSONDecodeError):
            pass

    # Sidecar text files are useful for libraries whose metadata is maintained manually.
    text_file = file.with_suffix(".description")
    if text_file.is_file():
        try:
            return text_file.read_text(encoding="utf-8")
        except OSError:
            pass
    return ""


class Command(BaseCommand):
    help = "Sync media files from the selected media folder."

    def handle(self, *args, **options):
        root = get_media_path().resolve()
        if not root.is_dir():
            raise CommandError(f"Media folder not found: {root}")

        added = 0
        folder_paths = set()
        seen_paths = set()
        for file in root.rglob("*"):
            if not file.is_file() or file.suffix.lower() not in MEDIA_EXTENSIONS:
                continue

            relative = file.relative_to(root).as_posix()
            seen_paths.add(relative)
            parts = file.relative_to(root).parts
            folder_paths.update("/".join(parts[:depth]) for depth in range(1, len(parts)))
            defaults = {
                "title": file.stem,
                "category": parts[0] if len(parts) > 1 else "General",
                "is_vid": file.suffix.lower() in VIDEO_EXTENSIONS,
                "file_size": file.stat().st_size,
                "description": video_description(file) if file.suffix.lower() in VIDEO_EXTENSIONS else "",
            }
            post, created = Post.objects.get_or_create(
                path=relative,
                defaults=defaults,
            )
            if not created:
                update_fields = []
                for field in ("title", "category", "is_vid", "file_size"):
                    if getattr(post, field) != defaults[field]:
                        setattr(post, field, defaults[field])
                        update_fields.append(field)
                if post.is_vid and defaults["description"] != post.description:
                    post.description = defaults["description"]
                    update_fields.append("description")
                if update_fields:
                    post.save(update_fields=update_fields)
            added += created

        with transaction.atomic():
            stale_paths = set(Post.objects.values_list("path", flat=True)) - seen_paths
            stale_paths = sorted(stale_paths)
            for start in range(0, len(stale_paths), 500):
                Post.objects.filter(path__in=stale_paths[start:start + 500]).delete()
            LibraryFolder.objects.all().delete()
            LibraryFolder.objects.bulk_create(
                (LibraryFolder(path=path) for path in sorted(folder_paths)),
                batch_size=500,
            )

        self.stdout.write(f"Added {added} media files from {root}.")
