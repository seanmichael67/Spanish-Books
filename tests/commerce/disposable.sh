#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
# No external DB URL is accepted. The isolated role credential is regenerated every run.

net=libros-proof-$RANDOM-$$
pg="$net-postgres"
rest="$net-rest"
network_id=''
pg_id=''
rest_id=''
cleanup_libros_proof() {
  if [[ -n "$rest_id" ]]; then docker rm -f "$rest_id" >/dev/null 2>&1 || true; fi
  if [[ -n "$pg_id" ]]; then docker rm -f "$pg_id" >/dev/null 2>&1 || true; fi
  if [[ -n "$network_id" ]]; then docker network rm "$network_id" >/dev/null 2>&1 || true; fi
}
trap cleanup_libros_proof EXIT
network_id=$(docker network create "$net")
pg_id=$(docker run --pull=never --rm -d --name "$pg" --network "$net" --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" postgres:17)
sql() { docker exec -i "$pg" psql -X -U postgres -v ON_ERROR_STOP=1 -qAt; }
for attempt in {1..60}; do
 if docker exec "$pg" pg_isready -U postgres -h 127.0.0.1 >/dev/null; then break; fi
 sleep 0.2
done
secret=$(openssl rand -hex 32)
jwtSecret=$(openssl rand -hex 32)
echo "create role anon; create role authenticated; create role service_role nologin bypassrls; create role authenticator login noinherit password '$secret'; grant anon, service_role to authenticator;" | sql
sql < supabase/migrations/20261205_beibei_libros_saas.sql
echo "grant all on all tables in schema public to service_role" | sql
sql < supabase/migrations/20261213_libros_orders.sql

jwt=$(SECRET="$jwtSecret" node -e 'const b=v=>Buffer.from(JSON.stringify(v)).toString("base64url"); const s=b({alg:"HS256",typ:"JWT"})+"."+b({role:"service_role",exp:Math.floor(Date.now()/1000)+1200}); console.log(s+"."+require("node:crypto").createHmac("sha256",process.env.SECRET).update(s).digest("base64url"))')
rest_id=$(docker run --pull=never --rm -d --name "$rest" --network "$net" -p 127.0.0.1::3000 -e "PGRST_DB_URI=postgres://authenticator:$secret@$pg:5432/postgres" -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$jwtSecret" public.ecr.aws/supabase/postgrest:v14.10)
port=$(docker port "$rest" 3000/tcp|cut -d: -f2)
url="http://127.0.0.1:$port"
curl -fs --max-time 2 --retry 4 --retry-connrefused "$url/" >/dev/null || { echo 'Disposable PostgREST did not start' >&2; exit 1; }
echo "Disposable PostgREST ready"
LIBROS_TEST_CONTAINER="$pg" LIBROS_TEST_REST="$url" LIBROS_TEST_JWT="$jwt" "$@"
