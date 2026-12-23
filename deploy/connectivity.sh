#!/bin/sh
# Explicit connectivity diagnostic. Does not authenticate, send mail, or change provider state.
# Do not run this from preflight. Invoke it only when you intend to test the network path.
set -eu
host="${1:-}"
if [ -z "$host" ]; then
  echo "Usage: deploy/connectivity.sh smtp.example.com [imap.example.com]"
  exit 2
fi
imap="${2:-$host}"
echo "DNS"
getent hosts "$host" || true
getent hosts "$imap" || true
echo "HTTPS endpoints"
curl --silent --show-error --head --max-time 20 https://oauth2.googleapis.com/ || true
curl --silent --show-error --head --max-time 20 https://gmail.googleapis.com/ || true
curl --silent --show-error --head --max-time 20 https://sheets.googleapis.com/ || true
echo "SMTP TLS negotiation"
printf 'EHLO outreachflow.local\r\nQUIT\r\n' | openssl s_client -connect "$host:587" -starttls smtp -servername "$host" -brief || true
echo "IMAP TLS negotiation"
printf 'a LOGOUT\r\n' | openssl s_client -connect "$imap:993" -servername "$imap" -brief || true
echo "Diagnostic finished. No message was submitted."
