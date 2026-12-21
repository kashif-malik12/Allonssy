BEGIN;
CREATE TABLE allonssy_agent.contributors (
 slug text PRIMARY KEY,
 profile_id uuid UNIQUE NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE
);
INSERT INTO allonssy_agent.contributors(slug,profile_id)
SELECT requested.slug,p.id FROM (VALUES
 ('ris-orangis-infos','infos.ris-orangis@allonssy.com'),
 ('sortir-ris-orangis','sortir.ris-orangis@allonssy.com'),
 ('evry-infos','infos.evry@allonssy.com'),
 ('grigny-infos','infos.grigny@allonssy.com'),
 ('essonne-infos','actu.essonne@allonssy.com')
) AS requested(slug,email) JOIN public.profiles p USING(email)
WHERE p.account_type='org' AND NOT p.is_admin AND NOT p.is_disabled;
DO $$ BEGIN
 IF (SELECT count(*) FROM allonssy_agent.contributors)<>5 THEN RAISE EXCEPTION 'Missing contributor profiles'; END IF;
END $$;
CREATE FUNCTION allonssy_agent.perform_contributor_action(op text, rid uuid, pid uuid, body text, contributor text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,allonssy_agent AS $$
DECLARE actor uuid; active boolean; prior actions%rowtype; output_id uuid; cap int; fingerprint text; items jsonb; publisher uuid; post_lat float8; post_lng float8; post_city text;
BEGIN
 SELECT bot,enabled INTO actor,active FROM settings WHERE singleton FOR UPDATE;
 IF active IS DISTINCT FROM true OR NOT EXISTS(SELECT FROM public.profiles WHERE id=actor AND is_official_bot AND NOT is_disabled) THEN
  RETURN '{"error":"disabled"}';
 END IF;
 IF contributor IS NOT NULL THEN
  IF op <> 'publish_post' THEN RETURN '{"error":"invalid_arguments"}'; END IF;
  SELECT p.id,p.latitude,p.longitude,p.city INTO publisher,post_lat,post_lng,post_city
  FROM contributors c JOIN public.profiles p ON p.id=c.profile_id
  WHERE c.slug=contributor AND p.account_type='org' AND NOT p.is_admin AND NOT p.is_disabled
   AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL FOR SHARE OF p;
  IF NOT FOUND THEN RETURN '{"error":"unavailable_contributor"}'; END IF;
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
 fingerprint:=encode(sha256(convert_to((CASE WHEN contributor IS NULL THEN jsonb_build_array(op,pid,body) ELSE jsonb_build_array(op,pid,body,contributor) END)::text,'UTF8')),'hex');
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
  VALUES(coalesce(publisher,actor),body,'public',coalesce(post_lat,48.653),coalesce(post_lng,2.411),coalesce(post_city,'Ris-Orangis'),'org','post','public') RETURNING id INTO output_id;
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
REVOKE ALL ON FUNCTION allonssy_agent.perform_contributor_action(text,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION allonssy_agent.perform_contributor_action(text,uuid,uuid,text,text) TO allonssy_muse;
COMMIT;
