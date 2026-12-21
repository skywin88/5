FROM node:22-alpine

RUN apk add --no-cache ffmpeg \
  && addgroup -S worker \
  && adduser -S -G worker worker \
  && mkdir -p /app /tmp/adult-worker \
  && chown -R worker:worker /app /tmp/adult-worker

WORKDIR /app
COPY --chown=worker:worker package.json ./
COPY --chown=worker:worker src ./src

USER worker

ENV NODE_ENV=production \
    WORKER_TEMP_DIR=/tmp/adult-worker

CMD ["node", "src/worker.mjs"]
