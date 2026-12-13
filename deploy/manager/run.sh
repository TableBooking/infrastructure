#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"
action=${1:-up}
image_version="${DINNER_IMAGE_VERSION:-$(tr -d '\r\n' < VERSION)}"
setup_image="${DINNER_SETUP_IMAGE:-${DINNER_IMAGE_REPOSITORY:-tientran05/dinnerdeserve}:setup-${image_version}}"
case "$action" in up|setup|pull|status|logs|stop) ;; *) echo 'Use run.sh up|setup|pull|status|logs|stop' >&2; exit 1 ;; esac
if [ ! -f settings.env ]; then
  cp settings.env.example settings.env
  echo 'Fill the six Supabase service URLs and two observer migration URLs in settings.env, then run again.'
  exit 0
fi
if [ "$action" = up ] || [ "$action" = setup ]; then
  docker run --rm --user "$(id -u):$(id -g)" --entrypoint node --mount "type=bind,source=$(pwd),target=/deploy" \
    "$setup_image" /deploy/configure-supabase.mjs validate
  docker run --rm --user "$(id -u):$(id -g)" --mount "type=bind,source=$(pwd),target=/deploy" \
    -e DINNER_IMAGE_REPOSITORY="${DINNER_IMAGE_REPOSITORY:-tientran05/dinnerdeserve}" \
    -e DINNER_IMAGE_VERSION="$image_version" \
    "$setup_image" configure
  docker run --rm --user "$(id -u):$(id -g)" --entrypoint node --mount "type=bind,source=$(pwd),target=/deploy" \
    "$setup_image" /deploy/configure-supabase.mjs apply
  docker compose config --quiet
fi
case "$action" in
  up) docker compose up -d --no-build --pull missing --wait --wait-timeout 240 ;;
  pull) docker compose pull ;;
  status) docker compose ps -a ;;
  logs) docker compose logs --tail=80 ;;
  stop) docker compose stop ;;
esac
