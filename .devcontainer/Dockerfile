FROM mcr.microsoft.com/devcontainers/javascript-node:1-24-bookworm

ARG TARGETARCH

USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl sqlite3 \
    && case "${TARGETARCH}" in \
         amd64) CLOUDFLARED_ARCH=amd64 ;; \
         arm64) CLOUDFLARED_ARCH=arm64 ;; \
         *) echo "Unsupported architecture: ${TARGETARCH}" && exit 1 ;; \
       esac \
    && curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CLOUDFLARED_ARCH}.deb" -o /tmp/cloudflared.deb \
    && dpkg -i /tmp/cloudflared.deb \
    && rm -f /tmp/cloudflared.deb \
    && rm -rf /var/lib/apt/lists/*

USER node
