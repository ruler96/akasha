ARG PLATFORM=linux/amd64
FROM --platform=${PLATFORM} node:24-trixie-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg poppler-utils imagemagick libheif-plugin-libde265 libheif-plugin-x265 libmagickcore-7.q16-10-extra \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY dist/server.mjs ./server.mjs
EXPOSE 8080
CMD ["node", "server.mjs"]
