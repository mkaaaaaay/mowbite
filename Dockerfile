# the app is plain static files, so it's built natively and only copied into the target arch image
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
# e.g. dev.42 in the dev image, shown after the version in the settings
ARG VERSION_SUFFIX
ENV VERSION_SUFFIX=$VERSION_SUFFIX
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# mowbite-art.js: the map's pictures for the home assistant card (scripts/build-art.mjs). without it the app is the same,
# version.json just doesn't say "art"
# with a .gz next to a file busybox httpd sends that to browsers that take gzip, a third of the size. not config.js, the
# container writes it at the start
RUN npm run build && mkdir /empty && \
    { node scripts/build-art.mjs || echo 'mowbite-art.js left out'; } && \
    find out -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.txt' -o -name '*.svg' -o -name '*.json' -o -name '*.bin' \) \
      ! -name config.js -size +1k -exec gzip -9 -k {} +

# mqtt client for the recorder and scheduler, and openssl with the CA certificates: busybox wget checks a server's
# certificate only through openssl s_client. unpacked for the target arch without running anything of it
FROM --platform=$BUILDPLATFORM alpine:3.22 AS mqtt
ARG TARGETARCH
RUN arch=$([ "$TARGETARCH" = arm64 ] && echo aarch64 || echo x86_64) && \
    apk add -q --root /mq --arch "$arch" --initdb --no-scripts --no-cache \
      --keys-dir "/usr/share/apk/keys/$arch" --repositories-file /etc/apk/repositories mosquitto-clients openssl ca-certificates-bundle

FROM busybox:1.37-musl
COPY --from=mqtt /mq/lib /lib
COPY --from=mqtt /mq/usr/lib /usr/lib
COPY --from=mqtt /mq/usr/bin/mosquitto_sub /mq/usr/bin/mosquitto_pub /mq/usr/bin/openssl /usr/bin/
COPY --from=mqtt /mq/etc/ssl /etc/ssl
COPY --from=build --chown=1000:1000 /app/out /www
COPY --chmod=755 docker/settings.cgi /www/cgi-bin/settings
COPY --chmod=755 docker/sensors.cgi /www/cgi-bin/sensors
COPY --chmod=755 docker/system.cgi /www/cgi-bin/system
COPY --chmod=755 docker/version.cgi /www/cgi-bin/version
COPY --chmod=755 docker/update.cgi /www/cgi-bin/update
COPY --chmod=755 docker/battery.cgi /www/cgi-bin/battery
COPY --chmod=755 docker/roslog.cgi /www/cgi-bin/roslog
COPY --chmod=755 docker/gpslog.cgi /www/cgi-bin/gpslog
COPY --chmod=755 docker/plannerlog.cgi /www/cgi-bin/plannerlog
COPY --chmod=755 docker/backups.cgi /www/cgi-bin/backups
COPY --chmod=755 docker/stats.cgi /www/cgi-bin/stats
COPY --chmod=755 docker/count.cgi /www/cgi-bin/count
COPY --chmod=755 docker/recorder.sh docker/scheduler.sh docker/logkeeper.sh docker/gpslog.sh docker/system.sh docker/battery.sh docker/stats.sh /
COPY --chmod=755 docker/schedule.cgi /www/cgi-bin/schedule
COPY --chmod=755 docker/notify.cgi /www/cgi-bin/notify
COPY --chmod=755 docker/notify.sh docker/count.sh /
COPY --chmod=755 docker/params.cgi /www/cgi-bin/params
COPY --chmod=755 docker/params.sh docker/bladewatch.sh /
COPY docker/notify.awk /notify.awk
COPY docker/bladewatch.awk /bladewatch.awk
COPY docker/params.awk docker/params.list /
COPY docker/origin.sh /origin.sh
COPY docker/broker.sh /broker.sh
COPY docker/openmower.sh /openmower.sh
COPY docker/updater.sh /updater.sh
COPY docker/recorder.awk /recorder.awk
COPY docker/cpu.awk /cpu.awk
COPY docker/battery.awk /battery.awk
COPY docker/stats.awk /stats.awk
COPY docker/logkeeper.awk /logkeeper.awk
COPY docker/httpd.conf /etc/httpd.conf
COPY --chmod=755 docker/schema.sh /schema.sh
COPY docker/entrypoint.sh /entrypoint.sh
# empty, writable settings dir. no RUN in this stage, so building for arm on a pc needs no emulation
COPY --from=build --chown=1000:1000 /empty /data
VOLUME /data
USER 1000
EXPOSE 8080
ENTRYPOINT ["/entrypoint.sh"]
