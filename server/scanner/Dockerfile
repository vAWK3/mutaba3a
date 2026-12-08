# mutaba3a-scanner (MUT-56): ClamAV behind a small Node shim. Cloud Run, ingress all but IAM-only (the API and the mirror
# scheduler), scale to zero. No database, no keys; its only grant is the signature-mirror bucket.
#
#   docker build -t mutaba3a-scanner server/scanner
#   docker build --target test -t mutaba3a-scanner-test server/scanner && docker run --rm mutaba3a-scanner-test
#
# A real clamd EICAR run (the image's own test target) proves the engine: `printf` the EICAR string into /scan.

FROM clamav/clamav:1.4 AS runtime
USER root
# MUT-1252: cvdupdate imports pkg_resources, which Python 3.14's pip no longer brings; setuptools 81 drops it too.
RUN apk add --no-cache nodejs python3 py3-pip \
 && pip install --no-cache-dir --break-system-packages cvdupdate==1.1.1 "setuptools<81"
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY clamd.conf /etc/clamav/clamd.conf
# clamd runs as the image's clamav user; the shim writes the mirror's signatures into its database directory.
RUN mkdir -p /var/lib/clamav /var/run/clamav && chown -R clamav:clamav /var/lib/clamav /var/run/clamav
USER clamav
ENV HOME=/tmp PORT=8080
EXPOSE 8080
ENTRYPOINT ["node", "src/server.mjs"]

FROM runtime AS test
COPY test ./test
USER root
# Unit tests (framing, replies), then the engine itself: a cold clamd on the CDN's signatures must call EICAR infected.
# `cvd --help` imports cvdupdate, so a missing module (MUT-1252) fails the build instead of the mirror job.
RUN cvd --help >/dev/null \
 && node --test \
 && (freshclam --quiet --datadir=/var/lib/clamav || true)
USER clamav
