#!/bin/sh
# Run the Lightning node by hand, supervised again on exit.
#
# The node normally runs under launchd (com.altradits.lnd). Use this only when
# the agent is broken or missing: it unloads the agent (a hand copy fights a
# supervised one for the data lock), stops any running copy gracefully, runs
# LND in the foreground, and puts supervision back when LND exits or this is
# interrupted (Ctrl-C, terminal closed). A kill -9 can't be caught: then reload
# the agent by hand (docs/manual-lnd.md section 8); the dashboard says the node
# is down until then.
#
# Run on the Mac that runs the node:  sh ~/altradits/deploy/node-manual.sh
set -u
LNDDIR="${LNDDIR:-$HOME/.lnd-altradits}"
LABEL="${LABEL:-com.altradits.lnd}"
PLIST="${PLIST:-$HOME/Library/LaunchAgents/$LABEL.plist}"
LND_BIN="${LND_BIN:-lnd}"
RO_MAC="$LNDDIR/data/chain/bitcoin/mainnet/readonly.macaroon"
IDN="$(id -u)"
BACK=0

back_to_supervised() {
  [ "$BACK" = 1 ] && return 0
  BACK=1
  wait 2>/dev/null || true # the hand copy finishes shutting down first
  if [ -f "$PLIST" ]; then
    echo "node-manual: supervision back on ($LABEL)"
    launchctl bootstrap "gui/$IDN" "$PLIST" 2>/dev/null \
      || launchctl kickstart "gui/$IDN/$LABEL" 2>/dev/null || true
  else
    echo "node-manual: $PLIST is missing, staying down. Fix the agent, then bootstrap it." >&2
  fi
}
trap back_to_supervised EXIT
trap 'back_to_supervised; exit 0' INT TERM HUP

echo "node-manual: unloading $LABEL (if loaded)"
launchctl bootout "gui/$IDN/$LABEL" 2>/dev/null || true
echo "node-manual: stopping any running copy gracefully"
lncli --lnddir="$LNDDIR" --network=mainnet stop >/dev/null 2>&1 || true
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  lncli --lnddir="$LNDDIR" --network=mainnet --macaroonpath="$RO_MAC" getinfo >/dev/null 2>&1 || break
  sleep 2
done
echo "node-manual: starting LND by hand (Ctrl-C returns to supervised)"
"$LND_BIN" --lnddir="$LNDDIR"
