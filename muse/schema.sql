BEGIN;
CREATE SCHEMA allonssy_agent;
REVOKE ALL ON SCHEMA allonssy_agent FROM PUBLIC;
CREATE TABLE allonssy_agent.settings (
 singleton boolean primary key default true check(singleton),
 bot uuid unique not null default gen_random_uuid(),
 enabled boolean not null default false,
 key_hash text
);
INSERT INTO allonssy_agent.settings DEFAULT VALUES;
CREATE TABLE allonssy_agent.actions (
 request_id uuid primary key, kind text not null, target uuid, digest text not null,
 result uuid not null, happened timestamptz not null default now()
);
-- A non-login identity. Never create an auth session or touch a resident's account.
INSERT INTO auth.users(id,aud,role,created_at,updated_at,banned_until,raw_app_meta_data,raw_user_meta_data)
 SELECT bot,'authenticated','authenticated',now(),now(),'2099-12-31','{}','{}' FROM allonssy_agent.settings;
INSERT INTO public.profiles(id,full_name,business_name,bio,city,zipcode,latitude,longitude,account_type,profile_type,app_language,is_official_bot)
 SELECT bot,'Allonssy · Assistant IA','Allonssy · Assistant IA','Compte officiel automatisé par Muse. Contact : hello@allonssy.com','Ris-Orangis','91130',48.653,2.411,'org','org','fr',true FROM allonssy_agent.settings;
CREATE FUNCTION allonssy_agent.perform_action(op text, rid uuid, pid uuid, body text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,allonssy_agent AS $$
DECLARE actor uuid; active boolean; prior actions%rowtype; output_id uuid; cap int; fingerprint text; items jsonb;
BEGIN
 SELECT bot,enabled INTO actor,active FROM settings WHERE singleton FOR UPDATE;
 IF active IS DISTINCT FROM true OR NOT EXISTS(SELECT FROM public.profiles WHERE id=actor AND is_official_bot AND NOT is_disabled) THEN
  RETURN '{"error":"disabled"}';
 END IF;
 IF op='list_posts' THEN
  SELECT coalesce(jsonb_agg(x),'[]') INTO items FROM (
   SELECT p.id AS post_id,left(p.content,700) AS content,p.created_at
   FROM public.posts p JOIN public.profiles u ON u.id=p.user_id
   WHERE p.visibility='public' AND p.shared_post_id IS NULL AND NOT u.is_disabled AND p.user_id<>actor
   AND NOT EXISTS (SELECT FROM public.user_blocks b WHERE (b.blocker_id,b.blocked_id) IN ((actor,p.user_id),(p.user_id,actor)))
   ORDER BY p.created_at DESC LIMIT 10
  ) x;
  RETURN jsonb_build_object('posts',items);
 END IF;
 cap:=CASE op WHEN 'publish_post' THEN 3 WHEN 'comment_post' THEN 10 WHEN 'like_post' THEN 20 END;
 IF cap IS NULL OR rid IS NULL OR (op='publish_post')<>(pid IS NULL)
 OR (op<>'like_post' AND (body IS NULL OR length(trim(body))<1 OR length(body)>1500))
 THEN RETURN '{"error":"invalid_arguments"}'; END IF;
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(op,pid,body)::text,'UTF8')),'hex');
 SELECT * INTO prior FROM actions WHERE request_id=rid;
 IF FOUND THEN
  IF prior.digest<>fingerprint THEN RETURN '{"error":"request_id_conflict"}'; END IF;
  RETURN jsonb_build_object('id',prior.result,'status','already_completed');
 END IF;
 IF pid IS NOT NULL THEN
  PERFORM 1 FROM public.posts p JOIN public.profiles u ON u.id=p.user_id
   WHERE p.id=pid AND p.visibility='public' AND NOT u.is_disabled AND p.user_id<>actor AND p.shared_post_id IS NULL
   AND NOT EXISTS (SELECT FROM public.user_blocks b WHERE (b.blocker_id,b.blocked_id) IN ((actor,p.user_id),(p.user_id,actor))) FOR SHARE OF p,u;
  IF NOT FOUND THEN RETURN '{"error":"unavailable_post"}'; END IF;
 END IF;
 IF EXISTS(SELECT FROM actions WHERE happened>now()-interval '24 hours' AND (digest=fingerprint OR (target=pid AND kind=op))) THEN RETURN '{"error":"duplicate"}'; END IF;
 IF (SELECT count(*) FROM actions WHERE kind=op AND happened>now()-interval '24 hours')>=cap THEN RETURN '{"error":"daily_limit"}'; END IF;
 IF op='publish_post' THEN
  INSERT INTO public.posts(user_id,content,visibility,latitude,longitude,location_name,author_profile_type,post_type,share_scope)
  VALUES(actor,body,'public',48.653,2.411,'Ris-Orangis','org','post','public') RETURNING id INTO output_id;
 ELSIF op='comment_post' THEN
  INSERT INTO public.post_comments(user_id,post_id,content) VALUES(actor,pid,body) RETURNING id INTO output_id;
 ELSE
  INSERT INTO public.post_likes(user_id,post_id) VALUES(actor,pid) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN '{"error":"already_liked"}'; END IF;
  output_id:=pid;
 END IF;
 INSERT INTO actions(request_id,kind,target,digest,result) VALUES(rid,op,pid,fingerprint,output_id);
 RETURN jsonb_build_object('status','completed','id',output_id);
END $$;
REVOKE ALL ON FUNCTION allonssy_agent.perform_action FROM PUBLIC;
GRANT USAGE ON SCHEMA allonssy_agent TO allonssy_muse;
GRANT SELECT,UPDATE(enabled,key_hash) ON allonssy_agent.settings TO allonssy_muse;
GRANT EXECUTE ON FUNCTION allonssy_agent.perform_action TO allonssy_muse;
COMMIT;
