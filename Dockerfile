FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

ENTRYPOINT ["sh", "/app/docker-entrypoint.sh"]

EXPOSE 8000

CMD ["sh", "-c", "python manage.py migrate --noinput && python manage.py sync_library && python manage.py collectstatic --noinput && exec gunicorn scrollr.wsgi:application --bind 0.0.0.0:8000"]
