FROM node:22-bookworm-slim
WORKDIR /app
COPY api/package.json api/package-lock.json ./
RUN npm ci
COPY api/tsconfig.json api/tsconfig.build.json ./
COPY api/src ./src
RUN npm run build
ENV PORT=4000
EXPOSE 4000
CMD ["node", "dist/server.js"]
