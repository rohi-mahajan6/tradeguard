FROM node:26-slim

WORKDIR /repo
COPY package.json package-lock.json tsconfig.base.json ./
COPY app/package.json app/
RUN npm ci -w app

COPY app/tsconfig.json app/
COPY app/src app/src
COPY app/public app/public

WORKDIR /repo/app
EXPOSE 3000
# exec replaces the shell so node is PID 1 and receives SIGTERM from docker compose stop.
CMD ["sh", "-c", "node --import tsx src/db/migrate.ts && exec node --import tsx src/server.ts"]
