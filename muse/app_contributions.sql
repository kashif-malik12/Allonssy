BEGIN;
CREATE OR REPLACE FUNCTION allonssy_agent.perform_contributor_action(op text, rid uuid, pid uuid, body text, contributor text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,allonssy_agent AS $$
DECLARE actor uuid; active boolean; prior actions%rowtype; output_id uuid; cap int; fingerprint text; items jsonb; publisher uuid; post_lat float8; post_lng float8; post_city text;
BEGIN
 SELECT bot,enabled INTO actor,active FROM settings WHERE singleton FOR UPDATE;
 IF active IS DISTINCT FROM true OR NOT EXISTS(SELECT FROM public.profiles WHERE id=actor AND is_official_bot AND NOT is_disabled) THEN
  RETURN '{"error":"disabled"}';
 END IF;
 IF contributor IS NOT NULL THEN
  IF op NOT IN ('publish_post','service_request','service_offer') THEN RETURN '{"error":"invalid_arguments"}'; END IF;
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
 cap:=CASE op WHEN 'publish_post' THEN 3 WHEN 'service_request' THEN 3 WHEN 'service_offer' THEN 3 WHEN 'comment_post' THEN 10 WHEN 'like_post' THEN 20 END;
 IF cap IS NULL OR rid IS NULL OR (op IN ('publish_post','service_request','service_offer'))<>(pid IS NULL)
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
 IF (SELECT count(*) FROM actions WHERE (kind=op OR (op IN ('publish_post','service_request','service_offer') AND kind IN ('publish_post','service_request','service_offer'))) AND happened>now()-interval '24 hours')>=cap THEN RETURN '{"error":"daily_limit"}'; END IF;
 IF op IN ('publish_post','service_request','service_offer') THEN
  INSERT INTO public.posts(user_id,content,visibility,latitude,longitude,location_name,author_profile_type,post_type,share_scope)
  VALUES(coalesce(publisher,actor),body,'public',coalesce(post_lat,48.653),coalesce(post_lng,2.411),coalesce(post_city,'Ris-Orangis'),'org',CASE WHEN op='publish_post' THEN 'post' ELSE op END,'public') RETURNING id INTO output_id;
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
CREATE OR REPLACE FUNCTION allonssy_agent.add_directory_listing(rid uuid, details jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,allonssy_agent AS $$
DECLARE active boolean; actor uuid; created uuid; prior actions%rowtype;
 name text:=trim(details->>'name'); canonical_city text; lat float8; lng float8;
 kind text:=details->>'kind'; category text:=details->>'category';
 source text:=details->>'source_url'; place text:=details->>'city';
 registration text:=details->>'siret'; description text:=trim(details->>'description');
 fingerprint text:=encode(sha256(convert_to(details::text,'UTF8')),'hex');
BEGIN
 SELECT enabled,bot INTO active,actor FROM settings WHERE singleton FOR UPDATE;
 IF active IS DISTINCT FROM true OR NOT EXISTS(SELECT FROM public.profiles WHERE id=actor AND is_official_bot AND NOT is_disabled) THEN RETURN '{"error":"disabled"}'; END IF;
 IF rid IS NULL OR coalesce(length(name),0) NOT BETWEEN 2 AND 120 OR coalesce(length(description),0) NOT BETWEEN 1 AND 700
   OR coalesce(kind,'') NOT IN ('restaurant','service_provider')
   OR coalesce(registration,'') !~ '^[0-9]{14}$'
   OR coalesce(source,'') !~ '^https://[^[:space:]]+$' OR length(source)>350
   OR coalesce(category,'') !~ '^[a-z][a-z0-9_]{1,39}$' THEN RETURN '{"error":"invalid_arguments"}'; END IF;
 IF kind='restaurant' AND category NOT IN ('fine_dining','fast_food','italian','middle_eastern','chinese','cafe_bakery','indian','japanese','pizza','other') THEN RETURN '{"error":"invalid_category"}'; END IF;
 IF kind='service_provider' AND category NOT IN ('home_trades','health_medical','auto_mobility','beauty_personal_care','professional_legal','education_fitness','b2b_industry','other') THEN RETURN '{"error":"invalid_category"}'; END IF;
 SELECT v.city_name,v.latitude,v.longitude INTO canonical_city,lat,lng FROM (VALUES
 ('ris-orangis','Ris-Orangis',48.653,2.411),('evry','Évry-Courcouronnes',48.625,2.429),('grigny','Grigny',48.657,2.385)
 ) v(slug,city_name,latitude,longitude) WHERE v.slug=place;
 IF NOT FOUND THEN RETURN '{"error":"unsupported_city"}'; END IF;
 SELECT * INTO prior FROM actions WHERE request_id=rid;
 IF FOUND THEN
  IF prior.kind<>'directory_listing' OR prior.digest<>fingerprint THEN RETURN '{"error":"request_id_conflict"}'; END IF;
  RETURN jsonb_build_object('status','already_completed','id',prior.result);
 END IF;
 IF EXISTS(SELECT FROM public.profiles p WHERE p.siret=registration OR (p.external_source='muse_directory' AND p.external_place_id=registration) OR (lower(trim(p.business_name))=lower(name) AND lower(p.city)=lower(canonical_city))) THEN RETURN '{"error":"duplicate_listing"}'; END IF;
 IF (SELECT count(*) FROM actions a WHERE a.kind='directory_listing' AND a.happened>now()-interval '24 hours')>=3 THEN RETURN '{"error":"daily_limit"}'; END IF;
 created:=gen_random_uuid();
 INSERT INTO auth.users(id,aud,role,created_at,updated_at,banned_until,raw_app_meta_data,raw_user_meta_data)
 VALUES(created,'authenticated','authenticated',now(),now(),'2099-12-31','{}','{}');
 INSERT INTO public.profiles(id,full_name,business_name,bio,city,latitude,longitude,account_type,profile_type,app_language,is_unclaimed,is_restaurant,restaurant_type,business_type,website,external_source,external_place_id)
 VALUES(created,name,name,description,canonical_city,lat,lng,'business','business','fr',true,kind='restaurant',CASE WHEN kind='restaurant' THEN category END,CASE WHEN kind='service_provider' THEN category END,source,'muse_directory',registration);
 INSERT INTO actions VALUES(rid,'directory_listing',null,fingerprint,created,now());
 RETURN jsonb_build_object('status','completed','id',created,'unclaimed',true);
END $$;
REVOKE ALL ON FUNCTION allonssy_agent.add_directory_listing(uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION allonssy_agent.add_directory_listing(uuid,jsonb) TO allonssy_muse;
COMMIT;
