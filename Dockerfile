FROM golang:1.22-alpine AS build
WORKDIR /build
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN go test ./... && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/wordprism .

FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata nodejs && adduser -D -u 10001 app
WORKDIR /app
COPY --from=build /out/wordprism /usr/local/bin/wordprism
COPY index.html cards.html admin.html LICENSE package.json ./
COPY src/ ./src/
COPY assets/ ./assets/
ENV ADDR=0.0.0.0:4180 WEB_ROOT=/app
USER app
EXPOSE 4180
HEALTHCHECK --interval=30s --timeout=5s --start-period=180s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:4180/api/books || exit 1
ENTRYPOINT ["/usr/local/bin/wordprism"]
