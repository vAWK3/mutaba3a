# mutaba3a-israel-backup (MUT-1211, ADR-453): the weekly Cloud Run job that copies the books, age-encrypted, to AWS S3
# il-central-1 (scripts/israel-backup.sh). No server, no port; Cloud Scheduler starts it on Sundays.
# Built and pushed by the operator (DEPLOYMENT.md §6j), from server/ so it can copy the script and its library:
#
#   docker build --platform linux/amd64 -f server/israel-backup/Dockerfile \
#     -t me-west1-docker.pkg.dev/<project>/mutaba3a/mutaba3a-israel-backup:<tag> server
#
# Tools: pg_dump 16 (Cloud SQL runs POSTGRES_16; a dump needs a client at least as new), age, curl and jq (the
# metadata server and the GCS JSON API, so no gcloud), and AWS CLI v2. CLI 2.23 or later is required: it sends a
# checksum with every PutObject, which S3 demands on a bucket with Object Lock retention.

FROM debian:bookworm-slim

ARG AWSCLI_VERSION=2.27.0

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg jq age unzip \
 && install -d /usr/share/postgresql-common/pgdg \
 && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
 && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
      > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client-16 \
 && curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64-${AWSCLI_VERSION}.zip" -o /tmp/awscli.zip \
 && unzip -q /tmp/awscli.zip -d /tmp \
 && /tmp/aws/install \
 && rm -rf /tmp/aws /tmp/awscli.zip \
 && apt-get purge -y gnupg unzip && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY scripts/israel-backup.sh scripts/
COPY scripts/lib/db-checks.sh scripts/lib/

# Nothing it needs runs as root; the only writable place it uses is its own temp dir.
RUN useradd --system --uid 10001 --home-dir /tmp backup
USER backup
ENV HOME=/tmp TMPDIR=/tmp

ENTRYPOINT ["bash", "/app/scripts/israel-backup.sh"]
