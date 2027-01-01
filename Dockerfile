##
## Multi-stage build for Composer (Svelte frontend + Spring Boot backend)
## Note: Requires DOCKER_BUILDKIT=1 for cache mount support
##
ARG BASE_IMAGE=public.ecr.aws/docker/library/eclipse-temurin:25-jre
ARG BUILD_IMAGE=public.ecr.aws/docker/library/eclipse-temurin:25-jdk
# ast-grep's native CLI publishes glibc builds, not musl builds. Keep the
# build-only frontend stage on Debian so npm can install the lint dependency.
ARG NODE_IMAGE=public.ecr.aws/docker/library/node:24.22.1-bookworm-slim

# ================================
# 1) FRONTEND BUILD STAGE (Svelte)
# ================================
FROM ${NODE_IMAGE} AS fe_builder
USER root
WORKDIR /workspace/frontend/email-client

# Upgrade npm to match the version used to generate the lock file
RUN npm install -g npm@12

# Copy package files explicitly (glob patterns can fail in some Docker contexts)
COPY frontend/email-client/package.json frontend/email-client/package-lock.json ./
COPY frontend/email-client/patches ./patches

# Install dependencies with cache mount for faster rebuilds
RUN --mount=type=cache,target=/root/.npm npm ci

# Copy only the frontend project so backend edits keep this stage cached
COPY frontend/email-client/ ./

# Ensure Vite outDir parent exists, then build and verify bundle output
RUN mkdir -p ../../src/main/resources/static/app/email-client && \
    npm run build && \
    echo "Verifying frontend build output..." && \
    test -f ../../src/main/resources/static/app/email-client/email-client.js && \
    ls -la ../../src/main/resources/static/app/email-client/

# ================================
# 2) BACKEND BUILD STAGE (Spring Boot)
# ================================
FROM ${BUILD_IMAGE} AS builder
WORKDIR /workspace

# Gradle wrapper and build config (rarely change)
COPY gradlew build.gradle.kts settings.gradle.kts gradle.properties ./
COPY gradle/ gradle/

# Copy main source and built frontend assets
COPY src/main src/main
COPY --from=fe_builder /workspace/src/main/resources/static/app/email-client /workspace/src/main/resources/static/app/email-client

# Build JAR with cache mount (avoids resolving test and linter deps)
RUN --mount=type=cache,target=/root/.gradle \
    chmod +x gradlew && \
    echo "Verifying frontend assets before Gradle build..." && \
    ls -la /workspace/src/main/resources/static/app/email-client/ && \
    ./gradlew bootJar --no-daemon -x test

# ================================
# 3) RUNTIME STAGE
# ================================
FROM ${BASE_IMAGE} AS runtime

# Install runtime dependencies and create non-root user in a single layer
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system app \
    && useradd --uid 10001 --gid app --home-dir /app --no-create-home --shell /usr/sbin/nologin app \
    && mkdir -p /app \
    && chown app:app /app

WORKDIR /app

ENV SPRING_PROFILES_ACTIVE=prod \
    PORT=8090 \
    JAVA_OPTS=""

# Copy runtime assets with final ownership to avoid a full overlayfs chown copy-up
COPY --chown=app:app data /app/data
COPY --chown=app:app --from=builder /workspace/build/libs/*.jar /app/app.jar
COPY --chown=app:app --from=builder /workspace/src/main/resources/static /app/static

USER app

EXPOSE 8090

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD curl -fsS --connect-timeout 2 --max-time 3 http://localhost:${PORT}/actuator/health || exit 1

ENTRYPOINT ["/bin/sh","-c","exec java ${JAVA_OPTS} -jar /app/app.jar"]
