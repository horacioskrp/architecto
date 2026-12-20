# syntax=docker/dockerfile:1
#
# Image de la Console Manager (SPA statique servie par nginx).
# IMPORTANT : le contexte de build est la RACINE du dépôt (pas manager/),
# afin de pouvoir embarquer la conf nginx isolée dans infra/nginx/.
#   docker build -f manager/Dockerfile -t architecto-manager .
# (le service docker-compose "manager" fixe déjà context: . et ce dockerfile.)

# ── Étape 1 : build Vite ──────────────────────────────────────────────────────
FROM node:22-alpine AS build
WORKDIR /app

# Variables de build Vite (préfixe VITE_, injectées à la compilation).
# Surchargeables via --build-arg. Défauts adaptés à une stack locale/compose.
ARG VITE_API_BASE_URL=http://localhost:8000
ARG VITE_AUTH_ENABLED=true
ARG VITE_KEYCLOAK_URL=http://localhost:8080
ARG VITE_MANAGER_REALM=architecto-manager
ARG VITE_MANAGER_CLIENT_ID=manager-web
ARG VITE_AUTH_SCOPE="openid profile email"
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_AUTH_ENABLED=$VITE_AUTH_ENABLED \
    VITE_KEYCLOAK_URL=$VITE_KEYCLOAK_URL \
    VITE_MANAGER_REALM=$VITE_MANAGER_REALM \
    VITE_MANAGER_CLIENT_ID=$VITE_MANAGER_CLIENT_ID \
    VITE_AUTH_SCOPE=$VITE_AUTH_SCOPE

# Dépendances (couche cache séparée)
COPY manager/package.json manager/package-lock.json* ./
RUN npm ci

# Sources + build de production → /app/dist
COPY manager/ ./
RUN npm run build

# ── Étape 2 : service statique nginx ──────────────────────────────────────────
FROM nginx:1.27-alpine AS runtime

# Conf nginx isolée dans infra/nginx/ (remplace la conf par défaut)
COPY infra/nginx/manager.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
