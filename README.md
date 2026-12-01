# Scrollr

Scrollr is a photo and video library. Docker Compose is the supported way to run it.

## Start Scrollr

No `.env` file is required to start Scrollr. The container generates a secret on first startup and saves it in the persistent state directory. By default, Docker mounts your home directory read-write and Scrollr uses this repository's `data/` folder. In Settings, you can choose any existing folder under your home directory. To use a different host root, copy `.env.example` to `.env` and set `SCROLLR_HOST_ROOT` there.

With Docker Desktop running, start the app from the project folder:

```sh
docker compose up --build
```

Open <http://127.0.0.1:8000>. Scrollr saves its SQLite database, favorites, and media folder setting under the folder configured by `STATE_DIR` (default `./var/docker`). This state folder is ignored by Git and stays on your computer when the container is recreated. You can also change the published port with `SCROLLR_PORT`.

The project code and templates are mounted into the container. After editing Python, templates, or styles, restart the service to load the changes without rebuilding the image:

```sh
docker compose restart scrollr
```

Rebuild with `docker compose up --build` only when dependencies or the Docker image itself change.

Stop Scrollr with `Ctrl+C`, or run `docker compose down`. Neither command removes your media or database.

## Library features

- Filter by photo, video, and GIF types (all selected by default) and by multiple categories, including nested folders. Favorites alone shows favorites from the whole library; selecting Favorites with categories limits the results to those categories.
- Choose 10, 25, or 50 posts per page, or use continuous scrolling that loads more posts as you reach the bottom.
- Sort alphabetically by title or by file size, largest first.
- Choose an absolute media folder path in Settings; the choice is saved in the persistent state directory and remains active across restarts. Paths must be under the mounted host root (your home directory by default).
- Choose Swipe as a third display type to browse one item at a time: swipe left to delete (with the existing undo window), right to favorite, up to advance to the next item below, or down to revisit the previous item above. Vertical scrolling uses the same snap behavior as Column view.
- Pinch images and videos to zoom on a phone; drag with one finger to pan while zoomed. Zoomed media can extend beyond its post.
- Click or tap the right third of a post to favorite it; favorites show a red heart in the top-right corner.
- Double-click or double-tap the left third of a post to delete it. The delete action has a five-second undo window.
- Videos start muted. Use the audio button at the bottom right of a video to unmute or mute it.
- Use the seek bar at the bottom of a video to jump to any point.
- Media titles and categories appear as separate lines at the bottom left when a post is hovered.
- Media requests are added to the page from top to bottom in the selected feed order. The browser manages how many load concurrently, and some files may finish before earlier ones.
- Videos support HTTP byte ranges, so playback and seeking can use sections of a file without waiting for the entire video to download.
- Videos load and play while visible, then pause and stop preloading when scrolled away. Unready videos show their buffered percentage.
- Media is kept in the browser's private cache and revalidated on refresh; unchanged files can be reused without downloading their contents again.
- Search video descriptions indexed from sibling `<video-name>.info.json` files or `<video-name>.description` files.

The container runs database migrations, syncs media metadata, and collects static files on startup. Restart it after adding media so new files and updated file sizes are indexed.

Gunicorn uses threaded workers so media streams do not block favorite and delete requests. Override `GUNICORN_WORKERS` or `GUNICORN_THREADS` in `.env` if you need to tune concurrency.

The Settings path field scans the selected folder immediately. Scrollr can delete files from the selected media folder, so the Docker media mount is read-write.
