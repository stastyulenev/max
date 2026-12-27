FROM python:3.12-slim

WORKDIR /app

# Зависимости ставим отдельным слоем, чтобы кэшировать сборку
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Код приложения и фронтенд
COPY backend/ backend/
COPY frontend/ frontend/

# Сервис задаёт порт через переменную окружения PORT (по умолчанию 8000)
ENV PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "exec uvicorn backend.main:app --host 0.0.0.0 --port ${PORT}"]