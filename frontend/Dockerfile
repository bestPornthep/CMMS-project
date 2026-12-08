# --- BUILD STAGE ---
FROM node:22-alpine AS builder

WORKDIR /usr/src/app

COPY package*.json ./
# npm ci rejects the Windows-generated lockfile on Linux (missing optional @emnapi packages); the backend image uses npm install too.
RUN npm install

COPY . .

# Production build; the API base URL comes from src/environments/environment.ts
RUN npx ng build

# --- RUN STAGE ---
FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /usr/src/app/dist/frontend/browser /usr/share/nginx/html

EXPOSE 80
