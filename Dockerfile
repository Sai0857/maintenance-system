FROM node:22-bookworm-slim AS frontend-build
WORKDIR /build
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN npm install --global pnpm@10 && pnpm install --frozen-lockfile
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src ./src
COPY frontend/public ./public
RUN pnpm build

FROM python:3.13-slim
WORKDIR /app/backend
ENV ENVIRONMENT=production \
    DATABASE_URL=sqlite:////data/ecmms.db \
    UPLOAD_DIR=/data/uploads \
    CORS_ORIGINS="" \
    PORT=8000 \
    PYTHONDONTWRITEBYTECODE=1
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=frontend-build /build/dist /app/frontend/dist
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port \"$PORT\""]
