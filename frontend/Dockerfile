# Stage 1: build the React app with Node
FROM node:22-alpine AS build
WORKDIR /app

# Install packages first so Docker can reuse this layer when only source code changes
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

# Empty = call the API on the same address as the website (nginx forwards it)
ARG VITE_API_URL=""
ARG VITE_MAX_FILE_MB=25
ENV VITE_API_URL=$VITE_API_URL VITE_MAX_FILE_MB=$VITE_MAX_FILE_MB
RUN npm run build

# Stage 2: serve the built files with nginx (the Node tools are left behind)
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1/healthz || exit 1
