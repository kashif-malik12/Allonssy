-- Expand restaurant_pages slug check to include privacy & terms, seed editable
-- French mandatory legal pages (Mentions légales, Confidentialité, CGV), and add
-- 30-day client_error_logs retention pruning.

alter table public.restaurant_pages drop constraint if exists restaurant_pages_slug_check;
alter table public.restaurant_pages add constraint restaurant_pages_slug_check
  check (slug = any (array['about'::text, 'allergens'::text, 'catering'::text, 'legal'::text, 'privacy'::text, 'terms'::text]));

insert into public.restaurant_pages(store_id, slug, title, content, enabled)
select
  s.id,
  p.slug,
  p.title,
  replace(
    replace(
      replace(p.body, '{{NAME}}', coalesce(s.name, 'Notre établissement')),
      '{{ADDRESS}}', coalesce(nullif(concat_ws(', ', s.address, s.postal_code, s.city), ''), '[Adresse à compléter]')
    ),
    '{{PHONE}}', coalesce(nullif(s.phone, ''), '[Téléphone à compléter]')
  ),
  true
from public.restaurant_stores s
cross join (
  values
    (
      'legal',
      'Mentions légales',
      E'Éditeur du site : {{NAME}}\nAdresse : {{ADDRESS}}\nTéléphone : {{PHONE}}\nSIRET : [SIRET À COMPLÉTER]\nDirecteur de la publication : [Nom du responsable]\n\nPlateforme & hébergement technique : Allonssy (https://app.allonssy.com)\n\nConformément à la loi n° 2004-575 du 21 juin 2004 (LCEN), veuillez compléter vos informations légales exactes dans votre espace Admin > Pages avant l''ouverture au public.'
    ),
    (
      'privacy',
      'Confidentialité (RGPD)',
      E'{{NAME}} collecte uniquement les données nécessaires à la préparation et au suivi de votre commande (nom, téléphone, créneau de retrait) ainsi qu''à l''inscription volontaire aux offres VIP.\n\nCookies & mesure d''audience : aucun traceur marketing (GA4, Meta, TikTok) n''est chargé sans votre consentement explicite. Vous pouvez modifier votre choix à tout moment via le bouton « Cookies » en pied de page.\n\nDroits d''accès, de rectification et de suppression (RGPD) : contactez {{NAME}} ({{PHONE}}) ou via la plateforme Allonssy.'
    ),
    (
      'terms',
      'CGV — Commande en ligne',
      E'Les présentes conditions régissent les commandes à emporter passées sur le site de {{NAME}}.\n\nPrix : affichés en euros TTC. Le règlement s''effectue au retrait ou par carte en ligne lorsque ce mode est activé.\n\nRetrait : le client se présente au créneau sélectionné à {{ADDRESS}}. En cas de retard ou d''empêchement, merci de prévenir l''établissement au {{PHONE}}.\n\nDroit de rétractation : conformément à l''article L.221-28 du Code de la consommation, les denrées périssables préparées à la commande ne bénéficient pas du droit de rétractation.'
    )
) as p(slug, title, body)
on conflict (store_id, slug) do nothing;

create or replace function public.prune_old_client_error_logs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.client_error_logs
  where created_at < now() - interval '30 days';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end $$;

revoke all on function public.prune_old_client_error_logs() from public, anon, authenticated;
notify pgrst, 'reload schema';
