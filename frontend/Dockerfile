FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=http://localhost:5000
ARG VITE_AI_URL=http://localhost:8000
ENV VITE_API_URL=$VITE_API_URL VITE_AI_URL=$VITE_AI_URL
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
# nginx renders templates/*.template with env vars at start-up (for the CSP connect-src)
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
ENV CSP_CONNECT_SRC="http://localhost:5000 ws://localhost:5000 http://localhost:8000"
EXPOSE 80
