# Dựng giao diện
FROM node:24-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/rules/package.json packages/rules/
COPY tools/chuyen-du-lieu/package.json tools/chuyen-du-lieu/
RUN npm ci -w @qlbs/web --no-audit --no-fund
COPY packages packages
COPY apps/web apps/web
RUN npm run build

# Chỉ lấy thư viện máy chủ cần lúc chạy
FROM node:24-alpine AS libs
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/rules/package.json packages/rules/
COPY tools/chuyen-du-lieu/package.json tools/chuyen-du-lieu/
RUN npm ci --omit=dev -w @qlbs/api -w @qlbs/chuyen-du-lieu --no-audit --no-fund

FROM node:24-alpine
# Cùng đời với máy chủ PostgreSQL: pg_dump cũ hơn sẽ từ chối sao lưu.
LABEL vn.qlbs=moi
RUN apk add --no-cache postgresql18-client restic tzdata && mkdir -p /du-lieu && chown node:node /du-lieu && chmod 700 /du-lieu
WORKDIR /app
ENV NODE_ENV=production TZ=Asia/Ho_Chi_Minh DATA_DIR=/du-lieu PORT=4000
COPY --from=libs /app/node_modules node_modules
COPY package.json ./
COPY packages packages
COPY apps/api apps/api
COPY tools tools
COPY --from=web /app/apps/web/dist apps/web/dist
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s CMD ["node", "-e", "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/api/src/server.ts"]
