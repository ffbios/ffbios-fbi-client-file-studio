FROM postgres:18-alpine
RUN apk add --no-cache aws-cli
# Public certificate, used only where PGSSLROOTCERT points to it.
COPY supabase-root-2021-ca.crt /etc/ssl/supabase-root-2021-ca.crt
COPY backup.sh /usr/local/bin/fbi-postgres-backup.sh
RUN chmod 0755 /usr/local/bin/fbi-postgres-backup.sh
ENTRYPOINT ["/bin/sh", "/usr/local/bin/fbi-postgres-backup.sh"]
