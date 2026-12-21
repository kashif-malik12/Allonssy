begin;
set local lock_timeout='4s';
create table restaurant_ops.pro_demos(
 category text primary key,fr jsonb not null,en jsonb not null,
 edits jsonb not null default '{}',revision bigint not null default 0
);
revoke all on restaurant_ops.pro_demos from public,anon,authenticated,service_role;
insert into restaurant_ops.pro_demos(category,fr,en) values
('home_trades','{"category":"home_trades","services":[{"name":"Rénovation intérieure"},{"name":"Menuiserie"},{"name":"Entretien"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","Sur rendez-vous","Fermé"],"name":"Atelier Orme","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"À Évry-Courcouronnes, notre équipe vous accompagne pour vos besoins en rénovation intérieure, menuiserie, entretien."}','{"category":"home_trades","services":[{"name":"Interior renovation"},{"name":"Carpentry"},{"name":"Maintenance"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","By appointment","Closed"],"name":"Atelier Orme","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"Our team in Évry-Courcouronnes can help with interior renovation, carpentry, maintenance."}'),
('health_medical','{"category":"health_medical","services":[{"name":"Consultations"},{"name":"Prévention"},{"name":"Suivi"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","Sur rendez-vous","Fermé"],"name":"Cabinet Aube","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"À Évry-Courcouronnes, notre équipe vous accompagne pour vos besoins en consultations, prévention, suivi."}','{"category":"health_medical","services":[{"name":"Consultations"},{"name":"Preventive care"},{"name":"Follow-up care"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","By appointment","Closed"],"name":"Cabinet Aube","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"Our team in Évry-Courcouronnes can help with consultations, preventive care, follow-up care."}'),
('professional_legal','{"category":"professional_legal","services":[{"name":"Conseil"},{"name":"Accompagnement"},{"name":"Analyse de dossiers"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","Sur rendez-vous","Fermé"],"name":"Ligne Conseil","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"À Évry-Courcouronnes, notre équipe vous accompagne pour vos besoins en conseil, accompagnement, analyse de dossiers."}','{"category":"professional_legal","services":[{"name":"Consultations"},{"name":"Advisory support"},{"name":"Case review"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","By appointment","Closed"],"name":"Ligne Conseil","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"Our team in Évry-Courcouronnes can help with consultations, advisory support, case review."}'),
('auto_mobility','{"category":"auto_mobility","services":[{"name":"Diagnostic"},{"name":"Révision"},{"name":"Réparation"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","Sur rendez-vous","Fermé"],"name":"Garage Horizon","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"À Évry-Courcouronnes, notre équipe vous accompagne pour vos besoins en diagnostic, révision, réparation."}','{"category":"auto_mobility","services":[{"name":"Diagnostics"},{"name":"Servicing"},{"name":"Repairs"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","By appointment","Closed"],"name":"Garage Horizon","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"Our team in Évry-Courcouronnes can help with diagnostics, servicing, repairs."}'),
('beauty_personal_care','{"category":"beauty_personal_care","services":[{"name":"Coupe"},{"name":"Coloration"},{"name":"Soins"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","Sur rendez-vous","Fermé"],"name":"Maison Lilas","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"À Évry-Courcouronnes, notre équipe vous accompagne pour vos besoins en coupe, coloration, soins."}','{"category":"beauty_personal_care","services":[{"name":"Haircuts"},{"name":"Colour"},{"name":"Treatments"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","By appointment","Closed"],"name":"Maison Lilas","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"Our team in Évry-Courcouronnes can help with haircuts, colour, treatments."}'),
('education_fitness','{"category":"education_fitness","services":[{"name":"Cours individuels"},{"name":"Ateliers"},{"name":"Coaching"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","Sur rendez-vous","Fermé"],"name":"Studio Élan","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"À Évry-Courcouronnes, notre équipe vous accompagne pour vos besoins en cours individuels, ateliers, coaching."}','{"category":"education_fitness","services":[{"name":"Private sessions"},{"name":"Workshops"},{"name":"Coaching"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","By appointment","Closed"],"name":"Studio Élan","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"Our team in Évry-Courcouronnes can help with private sessions, workshops, coaching."}'),
('b2b_industry','{"category":"b2b_industry","services":[{"name":"Audit"},{"name":"Intégration"},{"name":"Assistance"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","Sur rendez-vous","Fermé"],"name":"Forma Solutions","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"À Évry-Courcouronnes, notre équipe vous accompagne pour vos besoins en audit, intégration, assistance."}','{"category":"b2b_industry","services":[{"name":"Assessment"},{"name":"Integration"},{"name":"Support"}],"hours":["09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 18:00","09:00 – 17:00","By appointment","Closed"],"name":"Forma Solutions","city":"Évry-Courcouronnes","zip":"91000","phone":"01 99 00 00 00","description":"Our team in Évry-Courcouronnes can help with assessment, integration, support."}');

create function public.professional_demo_read(p_category text,p_lang text default 'fr',p_revision bigint default null,p_version_only boolean default false)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('revision',revision,'content',
   case when not p_version_only and revision is distinct from p_revision
   then (case when p_lang='en' then en else fr end)||edits end)
 from restaurant_ops.pro_demos where category=p_category
$$;

create function public.admin_professional_demo(p_category text,p_revision bigint,p_updates jsonb default '{}',p_reset boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare field text; val jsonb; item jsonb; pic bytea;
begin
 if not restaurant_ops.admin_ok() then raise exception 'Admin required' using errcode='42501';end if;
 if p_updates is null or p_reset is null or (p_reset and p_updates<>'{}'::jsonb) then raise exception 'Bad request';end if;
 if jsonb_typeof(p_updates)<>'object' or octet_length(p_updates::text)>3600000 then raise exception 'Invalid website data';end if;
 for field,val in select key,value from jsonb_each(p_updates) loop
   if field in ('name','description','phone','email','address','zip','city') then
     if jsonb_typeof(val)<>'string' or length(p_updates->>field)>(case field when 'description' then 2000 when 'phone' then 50 when 'email' then 254 when 'address' then 250 when 'zip' then 20 else 120 end)
       then raise exception 'Invalid contact information';end if;
     if field='email' and p_updates->>field<>'' and (p_updates->>field) !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then raise exception 'Invalid email';end if;
   elsif field='hours' then
     if jsonb_typeof(val)<>'array' or jsonb_array_length(val)<>7 or exists(select from jsonb_array_elements(val) x where jsonb_typeof(x)<>'string' or length(x#>>'{}')>100)
       then raise exception 'Invalid opening hours';end if;
   elsif field='services' then
     if jsonb_typeof(val)<>'array' or jsonb_array_length(val)>30 then raise exception 'Invalid services';end if;
     for item in select value from jsonb_array_elements(val) loop
       if jsonb_typeof(item)<>'object' or item-'name'-'text'<>'{}'::jsonb or jsonb_typeof(item->'name') is distinct from 'string' or
          length(trim(item->>'name')) not between 1 and 150 or jsonb_typeof(item->'text') is distinct from 'string' or length(item->>'text')>1500
          then raise exception 'Invalid service';end if;
     end loop;
   elsif field in ('photos','logo') then
     if field='logo' then
       if val='null'::jsonb then continue;end if;
       val:=jsonb_build_array(val);
     end if;
     if jsonb_typeof(val)<>'array' or jsonb_array_length(val)>6 then raise exception 'Invalid photos';end if;
     for item in select value from jsonb_array_elements(val) loop
       if jsonb_typeof(item)<>'string' then raise exception 'Invalid image';end if;
       pic:=decode(item#>>'{}','base64');
       if octet_length(pic) not between 16 and 350000 or
        (substring(pic from 1 for 3)<>decode('ffd8ff','hex') and substring(pic from 1 for 8)<>decode('89504e470d0a1a0a','hex'))
         then raise exception 'Invalid image';end if;
     end loop;
   else raise exception 'Unsupported website field';
   end if;
 end loop;

 update restaurant_ops.pro_demos set edits=case when p_reset then '{}'::jsonb else edits||p_updates end,revision=revision+1
 where category=p_category and revision=p_revision;
 if not found then raise exception 'Stale website';end if;
end $$;
revoke all on function public.professional_demo_read(text,text,bigint,boolean),public.admin_professional_demo(text,bigint,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.professional_demo_read(text,text,bigint,boolean) to anon,authenticated;
grant execute on function public.admin_professional_demo(text,bigint,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
