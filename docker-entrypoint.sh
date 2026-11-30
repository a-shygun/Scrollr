#!/bin/sh
set -eu

if [ -z "${DJANGO_SECRET_KEY:-}" ]; then
    secret_file=/state/django-secret-key
    if [ ! -s "$secret_file" ]; then
        umask 077
        python -c 'import secrets; print(secrets.token_urlsafe(64))' > "$secret_file.tmp"
        mv "$secret_file.tmp" "$secret_file"
    fi
    DJANGO_SECRET_KEY=$(cat "$secret_file")
    export DJANGO_SECRET_KEY
fi

exec "$@"
