FROM python:3.14-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements*.txt ./
RUN pip install --no-cache-dir -r requirements-docker.txt
COPY . .
RUN useradd --create-home app && chown -R app:app /app
USER app
EXPOSE 8000
CMD ["sh", "-c", "if [ \"$RUN_MIGRATIONS\" = \"1\" ]; then python manage.py migrate --noinput; fi; exec daphne -b 0.0.0.0 -p ${PORT:-8000} config.asgi:application"]
