FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
COPY --from=schema schema.sql /app/db/schema.sql
ENV SCHEMA_PATH=/app/db/schema.sql
# Run as the unprivileged built-in user, not root
USER node
EXPOSE 5000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
  CMD node -e "fetch('http://localhost:5000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "node scripts/migrate.js && node server.js"]
