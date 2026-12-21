# Shield: eigen server (Node) met rclone erin.
FROM rclone/rclone:latest
RUN apk add --no-cache nodejs
COPY app/ /app/
COPY start.sh /usr/local/bin/shield-start
RUN chmod 755 /usr/local/bin/shield-start
ENV TZ=Europe/Amsterdam RCLONE_CONFIG=/config/rclone.conf DATA_MAP=/data PORT=5572
EXPOSE 5572
LABEL org.opencontainers.image.title="Shield" org.opencontainers.image.source="https://github.com/jobberns82/shield" \
      org.opencontainers.image.vendor="© 2026 jobberns82. Alle rechten voorbehouden."
ENTRYPOINT ["/usr/local/bin/shield-start"]
