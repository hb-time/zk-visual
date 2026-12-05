# Stage 1: Build Vue 3 + Three.js frontend
FROM node:22-slim AS web-builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
RUN npm ci
COPY apps/web apps/web
RUN npm run build:web

# Stage 2: Build Rust Axum server
FROM rust:1-bookworm AS rust-builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates crates
RUN cargo build --release -p zk-server

# Stage 3: Minimal runtime image
FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=rust-builder /app/target/release/zk-server /usr/local/bin/zk-server
COPY --from=web-builder /app/apps/web/dist /app/apps/web/dist
COPY template-notes /app/template-notes
COPY examples/demo-notebook /app/examples/demo-notebook

ENV ZK_VISUAL_HOST=0.0.0.0
ENV ZK_VISUAL_PORT=3721
ENV ZK_VISUAL_DIST=/app/apps/web/dist
EXPOSE 3721

ENTRYPOINT ["zk-server"]
