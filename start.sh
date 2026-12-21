#!/bin/sh
# Shield: eerst rclone (intern), daarna de server.
# rclone luistert alleen op 127.0.0.1 binnen de container, met een wachtwoord dat bij elke start
# nieuw wordt gemaakt. Er hoeft geen poort open voor rclone zelf.
# Inloggen op de pagina gaat met SHIELD_USER en SHIELD_PASS uit de compose.
set -e
if [ -z "$SHIELD_USER" ] || [ -z "$SHIELD_PASS" ]; then
  echo "SHIELD_USER en SHIELD_PASS moeten in de compose staan. Gestopt."; exit 1
fi
mkdir -p "$(dirname "$RCLONE_CONFIG")" "$DATA_MAP"
[ -f "$RCLONE_CONFIG" ] || touch "$RCLONE_CONFIG"

RCLONE_INT_URL="http://127.0.0.1:5573"
RCLONE_INT_USER="intern"
RCLONE_INT_PASS="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
export RCLONE_INT_URL RCLONE_INT_USER RCLONE_INT_PASS
(
  # wachtwoord via de omgeving, niet zichtbaar in de proceslijst
  RCLONE_RC_USER="$RCLONE_INT_USER" RCLONE_RC_PASS="$RCLONE_INT_PASS"
  export RCLONE_RC_USER RCLONE_RC_PASS
  while true; do
    rclone rcd --rc-addr=127.0.0.1:5573 --rc-serve --rc-job-expire-duration=1h --log-level=INFO || true
    echo "rclone is gestopt; over 3 seconden opnieuw starten"
    sleep 3
  done
) &
echo "rclone gestart (intern, $(rclone version | head -1))"
exec node /app/server.js
