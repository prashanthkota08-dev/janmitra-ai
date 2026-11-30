FROM node:24-alpine AS frontend
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY src ./src
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 JANMITRA_DB=/data/cases.db PORT=3000
WORKDIR /app
COPY requirements.txt ./
RUN apt-get update && apt-get install -y --no-install-recommends espeak-ng \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir -r requirements.txt \
    && useradd --system --uid 10001 janmitra && mkdir /data && chown janmitra /data
RUN mkdir -p /opt/voices \
    && pip install --no-cache-dir piper-tts==1.4.1 \
    && (python -m piper.download_voices te_IN-padmavathi-medium --download-dir /opt/voices \
        || python -m piper.download_voices te_IN-padmavathi-medium --download-dir /opt/voices \
        || echo "Telugu neural model unavailable; using eSpeak NG.")
COPY backend ./backend
COPY --from=frontend /build/dist ./dist
USER janmitra
EXPOSE 3000
CMD ["sh","-c","exec uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-3000}"]
