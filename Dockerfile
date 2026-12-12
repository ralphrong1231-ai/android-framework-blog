# RA · RalpRong（芮傲）博客独立部署镜像：Bun 运行时，一个进程 serve 前端 + 接口 + SQLite
FROM oven/bun:1.3
WORKDIR /app
COPY package.json ./
RUN bun install --production=false
COPY . .
RUN bun run build
ENV PORT=3000 DATABASE_PATH=/app/data/blog.db
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["bun", "standalone/server.ts"]
