# syntax=docker/dockerfile:1
# Build stage: the service has no npm dependencies, so this only collects the files to ship.
# Base images are pinned by digest (an index digest, so one pin covers amd64 and arm64).
# The build stage runs on the builder's own CPU (BUILDPLATFORM): it only copies text files (no RUN, no native code),
# so the same files go into the amd64 and the arm64 image and no emulation is needed.
FROM --platform=$BUILDPLATFORM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /app
COPY package.json ./
COPY src ./src
# CSS, JS and the icon. The app reads them from /app/public when it starts and never writes there.
COPY public ./public

# Run stage: distroless, no shell and no package manager. Its entrypoint is already "node".
FROM gcr.io/distroless/nodejs26-debian13@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
WORKDIR /app
COPY --from=build --chown=10001:10001 /app /app
# Numeric user, so Kubernetes can check "runAsNonRoot" without looking up a name.
USER 10001:10001
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
# Nothing is written to disk by the app; /tmp is the only writable place when the root fs is read-only.
CMD ["src/server.js"]
