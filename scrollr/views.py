from django.conf import settings
from django.core.paginator import Paginator
from django.db.models import Q
from django.db.models import BigIntegerField, ExpressionWrapper, F, Value
from django.db.models.functions import Lower
from django.shortcuts import redirect
from django.http import JsonResponse
from django.shortcuts import render
from django.views.static import serve
from django.views.decorators.http import require_POST

from scrollr.models import LibraryFolder, Post


def index(request):
    posts = Post.objects.all().order_by("path")
    categories = set(
        posts.order_by().values_list("category", flat=True).distinct().order_by("category")
    )
    folder_paths = set(LibraryFolder.objects.values_list("path", flat=True))
    top_level_folders = {path for path in folder_paths if "/" not in path}
    parents = {path.rpartition("/")[0] for path in folder_paths if "/" in path}
    categories.difference_update(top_level_folders)
    categories.discard("")
    visible_folders = [
        path for path in folder_paths
        if "/" in path or path not in parents
    ]
    category_options = [
        {"name": path.rsplit("/", 1)[-1], "value": path}
        for path in visible_folders
    ] + [{"name": name, "value": name} for name in categories]
    category_options.sort(key=lambda option: (option["name"].casefold(), option["value"]))
    selected = request.GET.getlist("category")
    query = request.GET.get("q", "").strip()
    sort_by = request.GET.get("sort", "")
    if sort_by not in {"", "alphabet", "size"}:
        sort_by = ""

    if selected:
        category_filter = Q()
        for category in selected:
            if category == "favorites":
                category_filter |= Q(is_favorite=True)
            else:
                category_filter |= Q(path__startswith=f"{category}/") | Q(category=category)
        posts = posts.filter(category_filter)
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

    page_obj = Paginator(posts, 50).get_page(request.GET.get("page"))
    bundled = (settings.BASE_DIR / "data").resolve()
    return render(request, "scrollr/index.html", {
        "page_obj": page_obj,
        "category_options": [{"name": "Favorites", "value": "favorites"}] + category_options,
        "query": query,
        "sort_by": sort_by,
        "selected_category": selected,
        "selected_category_count": len(selected),
        "has_favorites_filter": "favorites" in selected,
        "can_delete_posts": settings.DATA_ROOT.resolve() != bundled,
        "page_range": page_obj.paginator.get_elided_page_range(page_obj.number),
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


def serve_media(request, path):
    return serve(request, path, document_root=settings.DATA_ROOT)


@require_POST
def toggle_favorite(request, path):
    post, _ = Post.objects.get_or_create(path=path)
    post.is_favorite = not post.is_favorite
    post.save(update_fields=["is_favorite"])
    return JsonResponse({"favorite": post.is_favorite})


@require_POST
def delete_media(request, path):
    try:
        (settings.DATA_ROOT / path).unlink(missing_ok=True)
    except OSError:
        return JsonResponse({"error": "Could not delete the media file"}, status=500)
    Post.objects.filter(path=path).delete()
    folder = path.rpartition("/")[0]
    while folder:
        if not Post.objects.filter(path__startswith=f"{folder}/").exists():
            LibraryFolder.objects.filter(path=folder).delete()
        folder = folder.rpartition("/")[0]
    return JsonResponse({"deleted": True})
