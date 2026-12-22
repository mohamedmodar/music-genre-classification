FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Vite bakes these into the bundle at build time. Keep the limits in step with the API's.
ARG VITE_MAX_UPLOAD_MB=20
ARG VITE_MAX_DURATION_SEC=600
ARG VITE_PLAYLIST_MAX_TRACKS=50
ENV VITE_API_MODE=http \
    VITE_MAX_UPLOAD_MB=$VITE_MAX_UPLOAD_MB \
    VITE_MAX_DURATION_SEC=$VITE_MAX_DURATION_SEC \
    VITE_PLAYLIST_MAX_TRACKS=$VITE_PLAYLIST_MAX_TRACKS
RUN npm run build

# Serves the app and forwards /api to the API container, so the browser sees one origin.
FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8080/ || exit 1
