from django.conf import settings
from django.core.paginator import Paginator
from django.db.models import Q
from django.db.models import BigIntegerField, ExpressionWrapper, F, Value
from django.db.models.functions import Lower
from django.shortcuts import redirect
from django.http import JsonResponse
from django.shortcuts import render
from django.views.decorators.http import require_POST
from django.utils.cache import patch_cache_control
from pathlib import Path
import mimetypes
from django.core.management import call_command
from django.core.exceptions import SuspiciousFileOperation
from django.http import FileResponse, Http404, HttpResponse, HttpResponseNotModified, StreamingHttpResponse
from django.utils._os import safe_join
from django.utils.http import http_date, parse_http_date

from scrollr.models import LibraryFolder, Post
from scrollr.media_paths import get_media_path, get_media_path_label, resolve_media_path


def index(request):
    posts = Post.objects.all().order_by("path")
    categories = set(posts.order_by().values_list("category", flat=True).distinct().order_by("category"))
    folder_paths = set(LibraryFolder.objects.values_list("path", flat=True))
    relative_folders = {path: path for path in folder_paths}
    top_level_folders = {path for path in relative_folders.values() if "/" not in path}
    parents = {path.rpartition("/")[0] for path in relative_folders.values() if "/" in path}
    categories.difference_update(top_level_folders)
    categories.discard("")
    visible_folders = [
        path for path, relative in relative_folders.items()
        if "/" in relative or relative not in parents
    ]
    category_options = [
        {"name": path.rsplit("/", 1)[-1], "value": path}
        for path in visible_folders
    ] + [{"name": name, "value": name} for name in categories]
    category_options.sort(key=lambda option: (option["name"].casefold(), option["value"]))
    selected = request.GET.getlist("category")
    media_type_values = ["photo", "video", "gif"]
    requested_media_types = request.GET.getlist("media_type")
    if "media_types_selected" in request.GET or requested_media_types:
        selected_media_types = [value for value in media_type_values if value in requested_media_types]
    else:
        selected_media_types = media_type_values.copy()
    query = request.GET.get("q", "").strip()
    sort_by = request.GET.get("sort", "")
    per_page = request.GET.get("per_page", "50")
    if per_page not in {"10", "25", "50", "continuous"}:
        per_page = "50"
    if sort_by not in {"", "alphabet", "size"}:
        sort_by = ""

    media_type_filter = Q()
    if "photo" in selected_media_types:
        media_type_filter |= Q(is_vid=False) & ~Q(path__iendswith=".gif")
    if "video" in selected_media_types:
        media_type_filter |= Q(is_vid=True)
    if "gif" in selected_media_types:
        media_type_filter |= Q(path__iendswith=".gif")
    if selected_media_types:
        posts = posts.filter(media_type_filter)
    else:
        posts = posts.none()

    selected_categories = [category for category in selected if category != "favorites"]
    if selected_categories:
        category_filter = Q()
        for category in selected_categories:
            category_filter |= Q(path__startswith=f"{category}/") | Q(category=category)
        posts = posts.filter(category_filter)
    if "favorites" in selected:
        posts = posts.filter(is_favorite=True)
    if query:
        posts = posts.filter(
            Q(title__icontains=query)
            | Q(category__icontains=query)
            | Q(description__icontains=query, is_vid=True)
        )

    if sort_by == "alphabet":
        posts = posts.order_by(Lower("title"), "path")
    elif sort_by == "size":
        posts = posts.order_by("-file_size", Lower("title"), "path")

    shuffle_seed = request.session.get("shuffle_seed")
    if shuffle_seed is not None and not sort_by:
        modulus = 2_147_483_647
        shuffled_order = ExpressionWrapper(
            (F("id") * Value(shuffle_seed)) % Value(modulus),
            output_field=BigIntegerField(),
        )
        posts = posts.order_by(shuffled_order, "path")

    page_size = 50 if per_page == "continuous" else int(per_page)
    page_obj = Paginator(posts, page_size).get_page(request.GET.get("page"))
    pagination_controls = []
    if per_page != "continuous" and page_obj.paginator.num_pages > 1:
        current_page = page_obj.number
        last_page = page_obj.paginator.num_pages
        targets = [
            ("«", "First page", 1, current_page > 1),
            ("−5", "5 pages back", max(1, current_page - 5), current_page > 1),
            ("‹", "Previous page", max(1, current_page - 1), page_obj.has_previous),
            ("›", "Next page", min(last_page, current_page + 1), page_obj.has_next),
            ("+5", "5 pages forward", min(last_page, current_page + 5), current_page < last_page),
            ("»", "Last page", last_page, current_page < last_page),
        ]
        for label, aria_label, target_page, enabled in targets:
            params = request.GET.copy()
            params["page"] = str(target_page)
            pagination_controls.append({
                "label": label,
                "aria_label": aria_label,
                "href": f"?{params.urlencode()}",
                "disabled": not enabled or target_page == current_page,
            })
    return render(request, "scrollr/index.html", {
        "page_obj": page_obj,
        "category_options": [{"name": "Favorites", "value": "favorites"}] + category_options,
        "query": query,
        "sort_by": sort_by,
        "per_page": per_page,
        "continuous_scroll": per_page == "continuous",
        "current_media_path": get_media_path_label(),
        "media_path_root": str(settings.HOST_MEDIA_ROOT or Path.home()),
        "media_root_notice": request.session.pop("media_root_notice", ""),
        "selected_category": selected,
        "selected_category_count": len(selected),
        "keep_filter_menu_open": request.GET.get("filter_menu_open") == "1",
        "selected_media_types": selected_media_types,
        "media_type_options": [
            {"name": "Photo", "value": "photo"},
            {"name": "Video", "value": "video"},
            {"name": "GIF", "value": "gif"},
        ],
        "has_favorites_filter": "favorites" in selected,
        "page_range": page_obj.paginator.get_elided_page_range(page_obj.number),
        "pagination_controls": pagination_controls,
    })


def shuffle_posts(request):
    from random import SystemRandom
    from urllib.parse import parse_qs, urlencode, urlsplit, urlunsplit

    request.session["shuffle_seed"] = SystemRandom().randrange(1, 2_147_483_647)
    referer = request.META.get("HTTP_REFERER", "/")
    parts = urlsplit(referer)
    query = parse_qs(parts.query, keep_blank_values=True)
    query.pop("sort", None)
    return redirect(urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query, doseq=True), parts.fragment)))


@require_POST
def set_media_root(request):
    raw_path = request.POST.get("media_path", "").strip()
    host_root = Path(settings.HOST_MEDIA_ROOT or Path.home()).expanduser().resolve()
    candidate = Path(raw_path).expanduser().resolve() if raw_path else Path(settings.DEFAULT_MEDIA_PATH).expanduser().resolve()

    if not candidate.is_relative_to(host_root):
        request.session["media_root_notice"] = (
            f"Choose a folder inside the mounted host directory ({host_root})."
        )
    elif not resolve_media_path(candidate).is_dir():
        request.session["media_root_notice"] = f"That folder is not available to Scrollr: {candidate}"
    else:
        try:
            settings.MEDIA_SUBPATH_PATH.parent.mkdir(parents=True, exist_ok=True)
            settings.MEDIA_SUBPATH_PATH.write_text(str(candidate), encoding="utf-8")
            call_command("sync_library")
            request.session["media_root_notice"] = f"Media folder set to {candidate}"
        except Exception as error:
            request.session["media_root_notice"] = f"Could not scan that folder: {error}"
    return redirect("index")


def serve_media(request, path):
    root = get_media_path().resolve()
    try:
        media_file = Path(safe_join(root, path)).resolve(strict=True)
    except (OSError, RuntimeError, SuspiciousFileOperation, ValueError):
        raise Http404("Media file not found")
    if not media_file.is_relative_to(root) or not media_file.is_file():
        raise Http404("Media file not found")

    stat = media_file.stat()
    size = stat.st_size
    etag = f'"{size:x}-{stat.st_mtime_ns:x}"'
    last_modified = http_date(stat.st_mtime)
    content_type = mimetypes.guess_type(media_file.name)[0] or "application/octet-stream"

    if request.method not in {"GET", "HEAD"}:
        return HttpResponse(status=405)

    if_range = request.headers.get("If-Range")
    range_header = request.headers.get("Range")
    if range_header and if_range:
        if if_range != etag:
            try:
                if int(stat.st_mtime) > parse_http_date(if_range):
                    range_header = None
            except (TypeError, ValueError, OverflowError):
                range_header = None

    if range_header:
        unit, separator, value = range_header.partition("=")
        if not separator or unit.strip().lower() != "bytes" or "," in value:
            range_header = None

    if not range_header:
        if_none_match = request.headers.get("If-None-Match")
        if if_none_match:
            tags = {tag.strip().removeprefix("W/") for tag in if_none_match.split(",")}
            if "*" in tags or etag in tags:
                response = HttpResponseNotModified()
            else:
                response = None
        else:
            modified_since = request.headers.get("If-Modified-Since")
            try:
                unchanged = modified_since and int(stat.st_mtime) <= parse_http_date(modified_since)
            except (TypeError, ValueError, OverflowError):
                unchanged = False
            response = HttpResponseNotModified() if unchanged else None

        if response is None:
            if request.method == "HEAD":
                response = HttpResponse(content_type=content_type)
                response["Content-Length"] = str(size)
            else:
                response = FileResponse(media_file.open("rb"), content_type=content_type)
    else:
        _, _, value = range_header.partition("=")
        start_text, dash, end_text = value.strip().partition("-")
        try:
            if not dash or size == 0:
                raise ValueError
            if not start_text:
                suffix_length = int(end_text)
                if suffix_length <= 0:
                    raise ValueError
                start = max(0, size - suffix_length)
                end = size - 1
            else:
                start = int(start_text)
                end = int(end_text) if end_text else size - 1
                if start < 0 or start >= size or end < start:
                    raise ValueError
                end = min(end, size - 1)
        except ValueError:
            response = HttpResponse(status=416)
            response["Content-Range"] = f"bytes */{size}"
            response["Accept-Ranges"] = "bytes"
            return response

        length = end - start + 1
        if request.method == "HEAD":
            response = HttpResponse(status=206, content_type=content_type)
        else:
            def chunks():
                with media_file.open("rb") as source:
                    source.seek(start)
                    remaining = length
                    while remaining:
                        chunk = source.read(min(64 * 1024, remaining))
                        if not chunk:
                            break
                        remaining -= len(chunk)
                        yield chunk

            response = StreamingHttpResponse(chunks(), status=206, content_type=content_type)
        response["Content-Length"] = str(length)
        response["Content-Range"] = f"bytes {start}-{end}/{size}"

    response["Accept-Ranges"] = "bytes"
    response["Last-Modified"] = last_modified
    response["ETag"] = etag
    patch_cache_control(response, private=True, max_age=0, must_revalidate=True)
    return response


@require_POST
def toggle_favorite(request, path):
    post, _ = Post.objects.get_or_create(path=path)
    post.is_favorite = not post.is_favorite
    post.save(update_fields=["is_favorite"])
    return JsonResponse({"favorite": post.is_favorite})


@require_POST
def delete_media(request, path):
    post = Post.objects.filter(path=path).first()
    if post is None:
        return JsonResponse({"error": "Media was not found in the library."}, status=404)

    relative_path = Path(path)
    if relative_path.is_absolute() or ".." in relative_path.parts:
        return JsonResponse({"error": "Invalid media path."}, status=400)

    root = get_media_path().resolve()
    media_file = root / relative_path
    try:
        resolved_file = media_file.resolve(strict=True)
    except OSError:
        return JsonResponse({"error": "Media file was not found."}, status=404)

    if not resolved_file.is_relative_to(root) or not resolved_file.is_file():
        return JsonResponse({"error": "Invalid media path."}, status=400)

    try:
        media_file.unlink()
    except OSError:
        return JsonResponse({"error": "Could not delete the media file."}, status=500)

    post.delete()
    folder = relative_path.parent.as_posix()
    while folder not in {"", "."}:
        if not Post.objects.filter(path__startswith=f"{folder}/").exists():
            LibraryFolder.objects.filter(path=folder).delete()
        folder = Path(folder).parent.as_posix()

    return JsonResponse({"deleted": True})
