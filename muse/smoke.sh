#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
net="muse-check-$$"
docker network create --internal "$net" >/dev/null
trap 'docker stop -t 1 "$net-db" "$net-api" >/dev/null 2>&1 || true; docker network rm "$net" >/dev/null' EXIT
docker run --rm -d --name "$net-db" --network "$net" --tmpfs /var/lib/postgresql/data -e POSTGRES_HOST_AUTH_METHOD=trust pgvector/pgvector:pg16 >/dev/null
for i in {1..30}; do docker exec "$net-db" pg_isready -h 127.0.0.1 -U postgres >/dev/null && break; sleep 1; done
sql(){ docker exec -i "$net-db" psql -U postgres -Xq -v ON_ERROR_STOP=1; }
sql <<'SQL'
create role allonssy_muse login;
create schema auth;
create table auth.users(id uuid,aud text,role text,created_at timestamptz,updated_at timestamptz,banned_until timestamptz,raw_app_meta_data jsonb,raw_user_meta_data jsonb);
create table profiles(id uuid primary key,full_name text,business_name text,bio text,city text,zipcode text,latitude float,longitude float,account_type text,profile_type text,app_language text,is_official_bot boolean,is_disabled boolean default false);
alter table profiles add column email text,add column is_admin boolean default false,add column siret text,add column external_source text,add column external_place_id text,add column is_unclaimed boolean,add column is_restaurant boolean,add column restaurant_type text,add column business_type text,add column website text;
insert into profiles(id,email,account_type,latitude,longitude) select gen_random_uuid(),email,'org',48.6,2.4 from unnest(array['infos.ris-orangis@allonssy.com','sortir.ris-orangis@allonssy.com','infos.evry@allonssy.com','infos.grigny@allonssy.com','actu.essonne@allonssy.com']) email;
create table posts(id uuid primary key default gen_random_uuid(),user_id uuid,content text,visibility text,latitude float,longitude float,location_name text,author_profile_type text,post_type text,share_scope text,shared_post_id uuid,created_at timestamptz default now());
create table post_comments(id uuid default gen_random_uuid(),user_id uuid,post_id uuid,content text);
create table post_likes(user_id uuid,post_id uuid,primary key(user_id,post_id));
create table user_blocks(blocker_id uuid,blocked_id uuid);
with p as (insert into profiles(id) values(gen_random_uuid()) returning id) insert into posts(user_id,content,visibility) select id,'sample','public' from p;
SQL
sql < schema.sql
sql < contributors.sql
sql < app_contributions.sql
docker run --rm -d --network "$net" --name "$net-api" -e PGHOST="$net-db" -e PGUSER=allonssy_muse -e PGDATABASE=postgres allonssy-muse-connector >/dev/null
sleep 1
docker exec -i "$net-api" python - <<'PY'
from urllib.request import Request,urlopen
import json,uuid
def call(path,data,headers):
    req=Request("http://127.0.0.1:8080/"+path,json.dumps(data).encode(),headers={"Content-Type":"application/json",**headers})
    return json.load(urlopen(req))
def admin(action,enabled=False):
    return call("api/allonssy/muse",dict(action=action,enabled=enabled),{"Origin":"https://superi.tradister.com","X-Superi-User":"test"})
key=admin("rotate")["token"]
def rpc(method,**params):
    return call("muse/mcp",dict(jsonrpc="2.0",id=1,method=method,params=params),{"Authorization":"Bearer "+key})["result"]
def tool(tool_name,**args):
    return json.loads(rpc("tools/call",name=tool_name,arguments=args)["content"][0]["text"])
assert rpc("initialize")["serverInfo"]["name"]=="allonssy"
assert len(rpc("tools/list")["tools"])==9
assert tool("list_posts")["error"]=="disabled"
assert admin("set",True)["enabled"]
pid=tool("list_posts")["posts"][0]["post_id"]
for name,args in [("publish_post",dict(content="Essai")),("comment_post",dict(post_id=pid,content="Merci")),("like_post",dict(post_id=pid))]:
    args["request_id"]=str(uuid.uuid4())
    assert tool(name,**args)["status"]=="completed"
    assert tool(name,**args)["status"]=="already_completed"
    args["request_id"]=str(uuid.uuid4())
    assert tool(name,**args)["error"]=="duplicate"
    print(name,"OK")
assert tool("publish_service_request",request_id=str(uuid.uuid4()),content="Besoin d’aide",contributor="evry-infos")["status"]=="completed"
listing=dict(request_id=str(uuid.uuid4()),kind="restaurant",name="Fiche fictive",city="grigny",siret="00000000000000",category="other",source_url="https://example.com",description="Test")
assert tool("add_directory_listing",**listing)["unclaimed"]
assert tool("add_directory_listing",**listing)["status"]=="already_completed"
assert not admin("set",False)["enabled"]
assert tool("publish_post",request_id=str(uuid.uuid4()),content="Test")["error"]=="disabled"
assert not admin("revoke")["configured"]
print("OFF, revocation and retry checks passed")
PY
