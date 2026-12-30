#!/usr/bin/env bash
# Move production to a new web address and a new version in one go, with a way back (#30). Run on the server as root.
#   move-address.sh prepare <commit>   puts <commit> on staging, checks everything, backs up, builds. Production doesn't change.
#   move-address.sh go                 the switch: new address, new version, old address forwards. Undoes itself if a check fails.
#   move-address.sh undo               back to the version and address from before. The database keeps what people added.
# The old address answers /api/* itself, so the browser extension, assistants, mail webhooks and one-click unsubscribe
# keep working. Every other page there forwards with a temporary redirect (302), so browsers don't remember it.
set -euo pipefail
OLD=lookout.ericdevlin.co; NEW=refd.ericdevlin.co; NAME=Refd
d=/opt/lookout; s=/opt/lookout-staging; p=/root/src/lookout-prod; cf=/etc/caddy/Caddyfile; w=/root/refd-move
next=lookout:refd-next; prev=lookout:pre-refd-move
stop() { echo "STOP: $*"; exit 1; }
[ "$(id -u)" = 0 ] || stop "run this as root. Nothing changed."
mkdir -p -m 700 $w; exec 9>$w/lock; flock -n 9 || stop "this is already running in another window."
health() { curl -fsS -m 10 "http://172.17.0.1:$1/api/health" 2>/dev/null || true; }
# Through this server's own Caddy, with a real certificate check, whatever DNS this machine has cached.
web() { curl -sS -m 15 --resolve "$1:443:127.0.0.1" "${@:3}" "https://$1$2"; }
setting() { sed -n "s/^$1=//p" $d/.env | tail -1 | tr -d "\"'" | sed 's#/$##'; }
up() { (cd $d && docker compose up -d --no-deps app) >/dev/null 2>&1; }
wait_for() { local h; for _ in $(seq 1 24); do sleep 5; h=$(health 3200); case "$h" in *'"ok":true'*"\"$1"*) return 0;; esac; done; return 1; }

undo() {
  [ -f $w/Caddyfile.before ] && [ -f $w/env.before ] || stop "there is nothing to undo."
  cat $w/Caddyfile.before > $cf; systemctl reload caddy || echo "Caddy didn't reload."
  cat $w/env.before > $d/.env; docker tag $prev lookout:latest; up || true
  if wait_for "$(cat $w/commit.before)"; then echo "The old version is back at https://$OLD"; else echo "The old version was started but doesn't answer yet: $(health 3200)"; fi
}

case "${1:-}" in
prepare)
  want=${2:-}; [[ "$want" =~ ^[0-9a-f]{40}$ ]] || stop "give the full commit. Nothing changed."
  h=$(health 3200); case "$h" in *'"ok":true'*) ;; *) stop "production isn't healthy: ${h:-no answer}. Nothing changed.";; esac
  free=$(df -Pk /var/lib/docker | awk 'NR==2{print int($4/1048576)}'); [ "$free" -ge 12 ] || stop "only $free GB free. Nothing changed."
  [ -z "$(git -C $p status --porcelain)" ] || stop "$p has local changes. Nothing changed."
  git -C $p fetch -q origin; git -C $p merge-base --is-ancestor "$want" origin/release/0.7.3 || stop "that commit isn't on the release branch. Nothing changed."
  git -C $p show "$want:deploy/docker-compose.yml" | cmp -s - $d/docker-compose.yml || stop "the compose file differs from the one in use. Nothing changed."
  echo "1 of 5  Production is healthy, $free GB free"
  # The new Caddyfile: the old site's block, copied for the new name, plus the forward on the old one.
  python3 - "$cf" "$OLD" "$NEW" "$w" <<'PY' || stop "the web server's settings aren't laid out as expected. Nothing changed. Send the lines above."
import re, sys
cf, old, new, w = sys.argv[1:]
text = open(cf).read(); lines = text.split("\n")
if new in text: sys.exit(f"{new} is already in {cf}")
starts = [i for i, l in enumerate(lines) if re.match(rf"\s*(https://)?{re.escape(old)}\s*\{{\s*$", l)]
if len(starts) != 1:
    print("\n".join(l for l in lines if old in l)); sys.exit(f"found {len(starts)} blocks for {old}")
a = starts[0]; depth = 0
for b in range(a, len(lines)):
    code = re.sub(r"(^|\s)#.*", "", lines[b])
    depth += len(re.findall(r"(?:^|\s)\{(?=\s|$)|\S\{$", code)) - len(re.findall(r"^\s*\}", code))
    if depth == 0: break
else: sys.exit("the block doesn't close")
body = lines[a + 1:b]
if not any("172.17.0.1:3200" in l for l in body):
    print("\n".join(lines[a:b + 1])); sys.exit("the block doesn't lead to production")
fresh = [f"{new} {{", *body, "}", ""]
forward = [f"\t@pages not path /api/*", f"\tredir @pages https://{new}{{uri}} 302"]
open(f"{w}/Caddyfile.both", "w").write("\n".join(lines[:a] + fresh + lines[a:]))
open(f"{w}/Caddyfile.moved", "w").write("\n".join(lines[:a] + fresh + [lines[a], *forward, *body] + lines[b:]))
PY
  for f in both moved; do caddy validate --config $w/Caddyfile.$f --adapter caddyfile >$w/caddy-$f.log 2>&1 || { tail -3 $w/caddy-$f.log; stop "the web server wouldn't accept the new settings. Nothing changed."; }; done
  [ "$(setting APP_URL)" = "https://$OLD" ] || stop "the app's own address is '$(setting APP_URL)', not https://$OLD. Nothing changed."
  [ "$(grep -c '^APP_URL=' $d/.env)" = 1 ] || stop "the app's settings name its address more than once. Nothing changed."
  echo "2 of 5  The new web server settings are valid (not in use yet)"
  /root/bin/lookout-deploy-staging >$w/staging.log 2>&1 || { tail -5 $w/staging.log; stop "the test site didn't build. Production didn't change."; }
  dep=$(docker image inspect -f '{{index .Config.Labels "co.ericdevlin.commit"}}' lookout:staging); case "$want" in "$dep"*) ;; *) stop "the test site is on '$dep', not on ${want:0:7}. Production didn't change.";; esac
  ok=0; for _ in $(seq 1 12); do case "$(health 3201)" in *'"ok":true'*) ok=1; break;; esac; sleep 5; done
  [ $ok = 1 ] || stop "the test site isn't healthy. Production didn't change."
  echo "3 of 5  The test site runs ${want:0:7}"
  (cd $d && docker compose exec -T db pg_dump -U lookout -d lookout -Fc) > $w/before.dump
  n=$( (cd $d && docker compose exec -T db pg_restore -l) < $w/before.dump | wc -l); [ "$n" -gt 20 ] || stop "the database backup looks empty. Production didn't change."
  echo "4 of 5  Database backed up, $n entries"
  git -C $p checkout -q --detach "$want"; sha=$(git -C $p rev-parse --short=7 HEAD)
  docker build -q -t $next --build-arg "GIT_COMMIT=$sha" --label "co.ericdevlin.commit=$sha" $p >/dev/null || stop "the new version didn't build. Production didn't change."
  echo "$sha" > $w/commit.next; sha256sum $cf $d/.env > $w/checked
  echo "5 of 5  Version $sha is built and waiting"
  echo "ALL GOOD. Production hasn't changed.";;
go)
  [ -f $w/checked ] && [ -f $w/commit.next ] || stop "run prepare first. Nothing changed."
  sha256sum --quiet -c $w/checked || stop "a settings file changed since prepare. Run prepare again. Nothing changed."
  docker image inspect $next >/dev/null 2>&1 || stop "the built version is gone. Run prepare again. Nothing changed."
  h=$(health 3200); case "$h" in *'"ok":true'*) ;; *) stop "production isn't healthy: ${h:-no answer}. Nothing changed.";; esac
  sha=$(cat $w/commit.next)
  here=$(python3 -c 'import socket,sys;print(socket.gethostbyname(sys.argv[1]))' $OLD 2>/dev/null || true); there=$(python3 -c 'import socket,sys;print(socket.gethostbyname(sys.argv[1]))' $NEW 2>/dev/null || true)
  [ -n "$there" ] && { [ "$there" = "$here" ] || hostname -I | tr ' ' '\n' | grep -qxF "$there"; } || stop "$NEW doesn't lead to this server yet ('${there:-nothing}'). Wait five minutes and run this again. Nothing changed."
  echo "$h" | sed -E 's/.*"commit":"([0-9a-f]+)".*/\1/' > $w/commit.before
  cp -p $cf $w/Caddyfile.before; cp -p $d/.env $w/env.before; docker tag lookout:latest $prev
  # The new address first, while it still shows the old version. Nobody knows it yet.
  cat $w/Caddyfile.both > $cf; systemctl reload caddy || { cat $w/Caddyfile.before > $cf; systemctl reload caddy; stop "the web server didn't take the new settings. They are back as they were."; }
  ok=0; for _ in $(seq 1 30); do case "$(web $NEW /api/health 2>/dev/null || true)" in *'"ok":true'*) ok=1; break;; esac; sleep 5; done
  [ $ok = 1 ] || { cat $w/Caddyfile.before > $cf; systemctl reload caddy; stop "$NEW didn't get its certificate in time. Nothing changed for visitors. Run this again in ten minutes."; }
  echo "1 of 4  https://$NEW answers with its own certificate"
  fail() { trap - ERR; echo "Putting everything back: $1"; undo; exit 1; }
  trap 'fail "line $LINENO failed"' ERR
  (cd $d && docker compose exec -T db pg_dump -U lookout -d lookout -Fc) > $w/at-switch.dump
  python3 - $d/.env "$OLD" "$NEW" "$NAME" <<'PY'
import re, sys
f, old, new, name = sys.argv[1:]
t = open(f).read()
t = re.sub(r"(?m)^APP_URL=.*$", f"APP_URL=https://{new}", t)
m = re.search(r"(?m)^EXTRA_ORIGINS=(.*)$", t)
have = [o for o in (m.group(1).strip("\"' ").split(",") if m else []) if o.strip()]
line = "EXTRA_ORIGINS=" + ",".join(dict.fromkeys([*have, f"https://{old}"]))
t = t[:m.start()] + line + t[m.end():] if m else t.rstrip("\n") + "\n" + line + "\n"
t = re.sub(r"(?m)^(MAIL_FROM=[\"']?)Lookout(?= *<)", rf"\g<1>{name}", t)
open(f, "w").write(t)
PY
  docker tag $next lookout:latest; up
  wait_for "$sha" || fail "the new version didn't come up"
  echo "2 of 4  Version $sha is running"
  cat $w/Caddyfile.moved > $cf; systemctl reload caddy; sleep 3
  echo "3 of 4  https://$OLD forwards"
  page=$(web $NEW /); case "$page" in *"$NAME"*) ;; *) fail "the new front page doesn't show";; esac
  [ "$(web $OLD '/signin?a=1' -o /dev/null -w '%{http_code} %{redirect_url}')" = "302 https://$NEW/signin?a=1" ] || fail "the old address doesn't forward"
  case "$(web $OLD /api/health)" in *'"ok":true'*) ;; *) fail "the old address stopped answering the extension";; esac
  trap - ERR
  sender=$(setting MAIL_FROM); case "$sender" in *"$NAME"*) ;; *) echo "Note: the emails' sender name isn't $NAME yet.";; esac
  echo "4 of 4  Front page, forwarding and the extension's door all check out"
  echo "ALL GOOD. $NAME is live at https://$NEW"
  echo "To go back: bash $0 undo";;
undo) undo;;
*) sed -n 2,5p "$0"; exit 2;;
esac
