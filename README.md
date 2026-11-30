# Scrollr

Scrollr is a photo and video library. Docker Compose is the supported way to run it.

## Start Scrollr

If you don't already have a `.env` file, copy the template. Generate a secret:

```sh
cp -n .env.example .env
openssl rand -hex 32
```

Put the generated value in `DJANGO_SECRET_KEY` and set `DATA_DIR` to your media folder in `.env`. If you access Scrollr from a phone, add your computer's LAN IP to `ALLOWED_HOSTS` there too.

With Docker Desktop running, start the app from the project folder:

```sh
docker compose up --build
```

Open <http://127.0.0.1:8000>. Compose mounts the folder configured by `DATA_DIR` as the media folder and saves the SQLite database under the folder configured by `STATE_DIR` (default `./var/docker`). Both stay on your computer when the container stops. You can also change the published port with `SCROLLR_PORT`.

The project code and templates are mounted into the container. After editing Python, templates, or styles, restart the service to load the changes without rebuilding the image:

```sh
docker compose restart scrollr
```

Rebuild with `docker compose up --build` only when dependencies or the Docker image itself change.

Stop Scrollr with `Ctrl+C`, or run `docker compose down`. Neither command removes your media or database.

## Library features

- Filter by multiple categories, including nested folders.
- Sort alphabetically by title or by file size, largest first.
- Pinch images to zoom on a phone; drag with one finger to pan while zoomed.
- Search video descriptions indexed from sibling `<video-name>.info.json` files or `<video-name>.description` files.

The container runs database migrations, syncs media metadata, and collects static files on startup. Restart it after adding media so new files and updated file sizes are indexed.
