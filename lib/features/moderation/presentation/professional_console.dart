import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show Clipboard, ClipboardData;
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/business_categories.dart';

import 'professional_site_editor.dart';

typedef ProfessionalData = Map<String, dynamic>;

class ProfessionalConsole extends StatefulWidget {
  const ProfessionalConsole({
    super.key,
    this.admin = false,
    this.revision = 0,
    this.fetch,
    this.mutate,
  });
  final bool admin;
  final int revision;
  final Future<ProfessionalData> Function()? fetch;
  final Future<void> Function(String, ProfessionalData)? mutate;
  @override
  State<ProfessionalConsole> createState() => _ProfessionalConsoleState();
}

class _ProfessionalConsoleState extends State<ProfessionalConsole> {
  static const ink = Color(0xff103c39), teal = Color(0xff08786d);
  final search = TextEditingController();
  final scroll = ScrollController();
  String ownership = 'all',
      visibility = 'all',
      category = 'all',
      city = 'all',
      specialty = 'all';
  bool loading = false, busy = false, error = false;
  int seq = 0;
  late final Timer timer;
  ProfessionalData? data;
  bool get fr => Localizations.localeOf(context).languageCode == 'fr';
  String t(String en, String french) => fr ? french : en;
  List<ProfessionalData> list(dynamic value) =>
      (value as List? ?? []).cast<ProfessionalData>();
  String normalized(Object? v) {
    var s = (v ?? '').toString().toLowerCase();
    for (final chars in ['eéèêë', 'aàâä', 'iîï', 'oôö', 'uûüù', 'cç']) {
      s = s.replaceAll(RegExp('[$chars]'), chars[0]);
    }
    return s.replaceAll(RegExp('[^a-z0-9]'), '');
  }

  String label(String? code) => code == null
      ? ''
      : localizedBusinessCategoryLabel(code, isFrench: fr).replaceAll('_', ' ');
  String join(List<dynamic> parts, [String sep = ' · ']) =>
      parts.whereType<String>().where((s) => s.trim().isNotEmpty).join(sep);
  bool shown(ProfessionalData r) =>
      r['listed'] == true && r['disabled'] != true;
  @override
  void initState() {
    super.initState();
    load();
    timer = Timer.periodic(const Duration(minutes: 1), (_) {
      if (!busy &&
          !loading &&
          ModalRoute.of(context)?.isCurrent == true &&
          WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) {
        load();
      }
    });
  }

  @override
  void didUpdateWidget(ProfessionalConsole oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.revision != widget.revision) {
      load();
    }
  }

  @override
  void dispose() {
    timer.cancel();
    search.dispose();
    scroll.dispose();
    super.dispose();
  }

  Future<void> load() async {
    final id = ++seq;
    setState(() {
      loading = true;
      error = false;
    });
    try {
      final result = widget.fetch != null
          ? await widget.fetch!()
          : await Supabase.instance.client.rpc(
              'professional_console',
              params: {'p_admin': widget.admin},
            );
      if (mounted && id == seq) {
        setState(() {
          data = ProfessionalData.from(result);
          loading = false;
        });
      }
    } catch (_) {
      if (mounted && id == seq) {
        setState(() {
          data = null;
          loading = false;
          error = true;
        });
      }
    }
  }

  void toast(String text) {
    if (mounted) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(text)));
    }
  }

  Future<void> save(String method, ProfessionalData params) async {
    if (busy || !mounted) return;
    setState(() => busy = true);
    try {
      if (widget.mutate != null) {
        await widget.mutate!(method, params);
      } else {
        await Supabase.instance.client.rpc(method, params: params);
      }
      toast(t('Listing updated', 'Fiche mise à jour'));
    } on PostgrestException catch (e) {
      toast(
        e.code == '23505'
            ? t(
                'Site name already in use. Choose another.',
                'Nom de site déjà utilisé. Choisissez un autre nom.',
              )
            : t(
                'Could not save. Refresh and retry.',
                'Échec. Actualisez et réessayez.',
              ),
      );
    } catch (_) {
      toast(
        t(
          'Could not save. Review the refreshed listing and try again.',
          'Modification impossible. Vérifiez la fiche actualisée.',
        ),
      );
    } finally {
      if (mounted) {
        setState(() => busy = false);
        await load();
      }
    }
  }

  Future<bool> confirm(String name, String text, String action) async =>
      await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          scrollable: true,
          title: Text(name),
          content: Text(text),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(t('Cancel', 'Annuler')),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(action),
            ),
          ],
        ),
      ) ??
      false;
  Future<void> toggle(ProfessionalData r, bool value) async {
    final message = value
        ? t(
            'Show this professional and their public service offers on Allonssy?',
            'Afficher ce professionnel et ses offres publiques sur Allonssy ?',
          )
        : t(
            'Hide this listing and its offers from public search and browsing? The account and services will be kept.',
            'Masquer cette fiche et ses offres dans les recherches et les listes publiques ? Le compte et les services seront conservés.',
          );
    if (await confirm(
      r['name'],
      message,
      value
          ? t('Show listing', 'Afficher la fiche')
          : t('Hide listing', 'Masquer la fiche'),
    )) {
      await save('professional_update', {
        'p_profile': r['id'],
        'p_revision': r['revision'],
        'p_listed': value,
      });
    }
  }

  Future<void> edit(ProfessionalData r) async {
    var text = r['description']?.toString() ?? '';
    final result = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        scrollable: true,
        title: Text(t('Service description', 'Description des services')),
        content: SizedBox(
          width: 460,
          child: TextFormField(
            initialValue: text,
            maxLength: 1500,
            minLines: 4,
            maxLines: 10,
            onChanged: (v) => text = v,
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(t('Cancel', 'Annuler')),
          ),
          FilledButton(
            onPressed: () {
              if (text.trim().isNotEmpty) Navigator.pop(ctx, text.trim());
            },
            child: Text(t('Save', 'Enregistrer')),
          ),
        ],
      ),
    );
    if (result != null) {
      await save('professional_update', {
        'p_profile': r['id'],
        'p_revision': r['revision'],
        'p_description': result,
      });
    }
  }

  Future<void> assign(ProfessionalData r, [ProfessionalData? claim]) async {
    final eligible = list(data?['accounts']);
    String query = '';
    final person = await showDialog<ProfessionalData>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) {
          final choices = eligible
              .where(
                (a) =>
                    (claim == null || claim['user'] == a['id']) &&
                    normalized(
                      join([a['name'], a['email'], a['phone']]),
                    ).contains(normalized(query)),
              )
              .toList();
          return AlertDialog(
            insetPadding: const EdgeInsets.all(14),
            title: Text(t('Verified accounts', 'Comptes vérifiés')),
            content: SizedBox(
              width: 460,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (claim == null)
                    TextField(
                      decoration: InputDecoration(
                        hintText: t(
                          'Name, email or phone',
                          'Nom, e-mail ou téléphone',
                        ),
                        prefixIcon: const Icon(Icons.search),
                      ),
                      onChanged: (v) => update(() => query = v),
                    ),
                  if (choices.isEmpty)
                    Text(
                      t(
                        'No verified account available for this selection.',
                        'Aucun compte vérifié pour cette sélection.',
                      ),
                    ),
                  Flexible(
                    child: ListView.builder(
                      shrinkWrap: true,
                      itemCount: choices.length,
                      itemBuilder: (_, i) {
                        final a = choices[i];
                        return ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: Text(a['name']),
                          subtitle: Text(join([a['email'], a['phone']], '\n')),
                          onTap: () => Navigator.pop(ctx, a),
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: Text(t('Cancel', 'Annuler')),
              ),
            ],
          );
        },
      ),
    );
    if (person == null || !mounted) return;
    final who = join([person['name'], person['email']]);
    if (await confirm(
      r['name'],
      t(
        'Assign this listing to $who? This account can edit its service description. Other pending claims will be declined.',
        'Attribuer cette fiche à $who ? Ce compte pourra modifier la description des services. Les autres demandes en attente seront refusées.',
      ),
      t('Confirm assignment', 'Confirmer l’attribution'),
    )) {
      await save('admin_professional_claim', {
        'p_profile': r['id'],
        'p_user': person['id'],
        'p_claim': claim?['id'],
      });
    }
  }

  Future<void> reject(ProfessionalData r, ProfessionalData claim) async {
    if (await confirm(
      r['name'],
      t(
        "Reject the claim from ${claim['name']}?",
        "Refuser la demande de ${claim['name']} ?",
      ),
      t('Reject claim', 'Refuser la demande'),
    )) {
      await save('admin_professional_claim', {
        'p_profile': r['id'],
        'p_user': claim['user'],
        'p_claim': claim['id'],
        'p_reject': true,
      });
    }
  }

  Widget tag(String s, {bool good = false, bool warning = false}) => Container(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(9),
      color: warning
          ? const Color(0xffffefcf)
          : good
          ? const Color(0xffd9f4e9)
          : const Color(0xffeef3f6),
    ),
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
    child: Text(
      s,
      style: TextStyle(
        color: warning
            ? const Color(0xff774d00)
            : good
            ? teal
            : ink,
        fontSize: 12,
        fontWeight: FontWeight.w700,
      ),
    ),
  );
  Widget heading(String text) => Text(
    text,
    style: const TextStyle(
      color: ink,
      fontWeight: FontWeight.w800,
      fontSize: 16,
    ),
  );
  Widget selectable(String text) => SelectionArea(child: Text(text));
  Widget details(ProfessionalData r) {
    final claims = list(r['claims']);
    final owner = r['owner_id'] != null;
    final site = Uri.tryParse(r['website'] ?? '');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        heading(t('Business details', 'Coordonnées')),
        selectable(
          join([
            r['address'],
            join([r['zipcode'], r['city']], ' '),
            r['phone'],
            if (r['siret'] != null) "SIRET · ${r['siret']}",
            if (r['created'] != null)
              "${t('Added', 'Ajoutée')} · ${r['created']}",
          ], '\n'),
        ),
        Wrap(
          spacing: 8,
          children: [
            if (site != null &&
                ['http', 'https'].contains(site.scheme) &&
                site.host.isNotEmpty)
              TextButton.icon(
                onPressed: () => launchUrl(site, webOnlyWindowName: '_blank'),
                icon: const Icon(Icons.open_in_new, size: 17),
                label: Text(site.host),
              ),
            if (r['latitude'] != null && r['longitude'] != null)
              TextButton.icon(
                onPressed: () => launchUrl(
                  Uri.https('www.google.com', '/maps/search/', {
                    'api': '1',
                    'query': "${r['latitude']},${r['longitude']}",
                  }),
                  webOnlyWindowName: '_blank',
                ),
                icon: const Icon(Icons.map_outlined, size: 17),
                label: Text(t('Map', 'Carte')),
              ),
          ],
        ),
        if (widget.admin) ...[
          const Divider(),
          heading(t('Ownership', 'Propriétaire')),
          if (owner)
            selectable(
              join([
                r['owner_name'],
                r['owner_email'],
                r['owner_phone'],
                r['verified'] == true
                    ? t('Verified email', 'E-mail vérifié')
                    : t('Email unverified', 'E-mail non vérifié'),
                if (r['assigned'] != null)
                  "${t('Assigned', 'Attribué')} · ${r['assigned']}",
                if (r['last_login'] != null)
                  "${t('Last login', 'Dernière connexion')} · ${r['last_login']}",
              ], '\n'),
            )
          else
            Text(t('Unclaimed', 'Non revendiqué')),
          if (!owner && r['unclaimed'] == true)
            Align(
              alignment: Alignment.centerLeft,
              child: FilledButton.icon(
                onPressed: busy ? null : () => assign(r),
                icon: const Icon(Icons.person_add_alt),
                label: Text(t('Assign owner', 'Attribuer un propriétaire')),
              ),
            ),
          const SizedBox(height: 10),
          heading(t('Pending claims', 'Demandes en attente')),
          if (claims.isEmpty)
            Text(t('No pending claims', 'Aucune demande en attente')),
          for (final c in claims) ...[
            const SizedBox(height: 8),
            selectable(
              join([
                c['date'],
                c['name'],
                c['email'],
                c['phone'],
                c['proof'],
              ], '\n'),
            ),
            Wrap(
              spacing: 8,
              children: [
                FilledButton(
                  onPressed: busy ? null : () => assign(r, c),
                  child: Text(t('Review and assign', 'Vérifier et attribuer')),
                ),
                TextButton(
                  onPressed: busy ? null : () => reject(r, c),
                  child: Text(t('Reject', 'Refuser')),
                ),
              ],
            ),
          ],
        ],
      ],
    );
  }

  Widget services(ProfessionalData r) {
    final offers = list(r['services']);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (r['details'] != null &&
            normalized(r['details']) != normalized(r['description']))
          Text(r['details']),
        if (offers.isEmpty)
          Text(
            t(
              'No separate service offers have been posted.',
              'Aucune offre de service publiée séparément.',
            ),
          ),
        for (final item in offers) ...[
          heading(
            join([
              item['name'] ?? t('Service offer', 'Offre de service'),
              if (item['price'] != null) "${item['price']} €",
            ]),
          ),
          if (item['text'] != item['name']) Text(item['text'] ?? ''),
          Text(
            join([
              item['date'],
              switch (item['status']) {
                'available' => t('Available', 'Disponible'),
                'reserved' => t('Reserved', 'Réservé'),
                'sold' => t('Sold', 'Vendu'),
                _ => '',
              },
            ]),
          ),
          const Divider(),
        ],
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: busy ? null : () => edit(r),
            icon: const Icon(Icons.edit_outlined, size: 17),
            label: Text(
              t(
                'Edit service description',
                'Modifier la description des services',
              ),
            ),
          ),
        ),
      ],
    );
  }

  String demoCategory = 'home_trades';

  Future<void> demoManager([String? initial]) async {
    var selected = businessMainCategories.contains(initial)
        ? initial!
        : demoCategory;
    var feedback = '';
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, refresh) {
          final title = label(selected);
          return AlertDialog(
            scrollable: true,
            title: Text(t('Professional demo', 'Démo professionnelle')),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  t(
                    'Each profession has a separate public demo. Changes stay until you reset that profession. Use sample information only.',
                    'Chaque métier a une démo publique distincte. Les modifications restent jusqu’à sa réinitialisation. Utilisez des données fictives.',
                  ),
                ),
                const SizedBox(height: 18),
                DropdownButtonFormField<String>(
                  initialValue: selected,
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: t('Profession', 'Métier'),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    for (final k in businessMainCategories)
                      DropdownMenuItem(
                        value: k,
                        child: Text(label(k), overflow: TextOverflow.ellipsis),
                      ),
                  ],
                  onChanged: (v) {
                    if (v != null) {
                      refresh(() {
                        selected = v;
                        feedback = '';
                      });
                    }
                  },
                ),
                const SizedBox(height: 16),
                FilledButton.icon(
                  icon: const Icon(Icons.edit_outlined),
                  label: Text(t('Edit demo', 'Modifier la démo')),
                  onPressed: () async {
                    final category = selected;
                    final result = await Navigator.push<bool>(
                      ctx,
                      MaterialPageRoute(
                        builder: (_) => ProfessionalSiteEditor(
                          demo: true,
                          name: title,
                          read: () async => ProfessionalData.from(
                            await Supabase.instance.client.rpc(
                              'professional_demo_read',
                              params: {
                                'p_category': category,
                                'p_lang': fr ? 'fr' : 'en',
                              },
                            ),
                          ),
                          write: (revision, updates) async {
                            await Supabase.instance.client.rpc(
                              'admin_professional_demo',
                              params: {
                                'p_category': category,
                                'p_revision': revision,
                                'p_updates': updates,
                              },
                            );
                          },
                        ),
                      ),
                    );
                    if (result == true && ctx.mounted) {
                      refresh(
                        () => feedback = t('Demo saved', 'Démo enregistrée'),
                      );
                    }
                  },
                ),
                OutlinedButton.icon(
                  icon: const Icon(Icons.open_in_new),
                  label: Text(t('Open demo', 'Ouvrir la démo')),
                  onPressed: () => openSite({'category': selected}, demo: true),
                ),
                OutlinedButton.icon(
                  icon: const Icon(Icons.copy, size: 16),
                  label: Text(t('Copy customer link', 'Copier le lien client')),
                  onPressed: () async {
                    final category = selected;
                    final link = Uri.https('pro-preview.allonssy.com', '/', {
                      'demo': category,
                      'lang': fr ? 'fr' : 'en',
                    }).toString();
                    try {
                      await Clipboard.setData(ClipboardData(text: link));
                      if (ctx.mounted && selected == category) {
                        refresh(
                          () => feedback = t(
                            'Link copied · $title',
                            'Lien copié · $title',
                          ),
                        );
                      }
                    } catch (_) {
                      if (!ctx.mounted) return;
                      await showDialog<void>(
                        context: ctx,
                        builder: (dialog) => AlertDialog(
                          scrollable: true,
                          title: Text(title),
                          content: SelectableText(link),
                          actions: [
                            TextButton(
                              onPressed: () => Navigator.pop(dialog),
                              child: Text(t('Close', 'Fermer')),
                            ),
                          ],
                        ),
                      );
                    }
                  },
                ),
                Text(
                  t(
                    'Customers see only the selected profession.',
                    'Le client voit uniquement le métier choisi.',
                  ),
                  style: Theme.of(ctx).textTheme.bodySmall,
                ),
                TextButton.icon(
                  icon: const Icon(Icons.refresh),
                  label: Text(t('Reset demo', 'Réinitialiser la démo')),
                  onPressed: () async {
                    final category = selected;
                    try {
                      final rev = await Supabase.instance.client.rpc(
                        'professional_demo_read',
                        params: {
                          'p_category': category,
                          'p_lang': fr ? 'fr' : 'en',
                          'p_version_only': true,
                        },
                      );
                      if (!ctx.mounted ||
                          !await confirm(
                            title,
                            t(
                              'Remove all edits and photos for this demo and restore its sample website? Other professions and customer websites stay unchanged.',
                              'Effacer les modifications et photos de cette démo et restaurer le modèle ? Les autres métiers et sites clients restent inchangés.',
                            ),
                            t('Reset demo', 'Réinitialiser la démo'),
                          )) {
                        return;
                      }
                      await Supabase.instance.client.rpc(
                        'admin_professional_demo',
                        params: {
                          'p_category': category,
                          'p_revision': rev['revision'],
                          'p_reset': true,
                        },
                      );
                      if (ctx.mounted) {
                        refresh(
                          () => feedback = t(
                            'Sample website restored',
                            'Site de démonstration restauré',
                          ),
                        );
                      }
                    } catch (_) {
                      if (ctx.mounted) {
                        refresh(
                          () => feedback = t(
                            'Reset failed. Please retry.',
                            'Échec. Veuillez réessayer.',
                          ),
                        );
                      }
                    }
                  },
                ),
                if (feedback.isNotEmpty)
                  Text(
                    feedback,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
              ],
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: Text(t('Close', 'Fermer')),
              ),
            ],
          );
        },
      ),
    );
    demoCategory = selected;
  }

  Uri siteUri(String slug, {String? category, String? pass}) => Uri(
    scheme: 'https',
    host: 'pro-$slug.allonssy.com',
    path: '/',
    queryParameters: {'lang': fr ? 'fr' : 'en', 'category': ?category},
    fragment: pass == null ? null : 'pass=$pass',
  );

  Future<void> openSite(ProfessionalData r, {bool demo = false}) async {
    try {
      final s = r['site'];
      String? pass;
      if (!demo && s['test'] == true) {
        pass = await Supabase.instance.client.rpc(
          'professional_site_pass',
          params: {'p_profile': r['id']},
        );
      }
      final uri = demo
          ? siteUri('preview', category: r['category'])
          : siteUri(s['slug'], pass: pass);
      if (!await launchUrl(uri, webOnlyWindowName: '_blank')) {
        throw StateError('link');
      }
    } catch (_) {
      toast(
        t(
          'Could not open website. Refresh and retry.',
          'Site inaccessible. Actualisez la page.',
        ),
      );
    }
  }

  Future<void> siteAction(
    ProfessionalData r,
    String action,
    String title,
    String message,
  ) async {
    if (!await confirm(r['name'], message, title)) return;
    await save('admin_professional_site', {
      'p_profile': r['id'],
      'p_action': action,
      'p_revision': r['revision'],
    });
  }

  Future<void> createSite(ProfessionalData r) async {
    var suggested = normalized(r['name']);
    if (suggested.length > 36) suggested = suggested.substring(0, 36);
    if (suggested.length < 3 || suggested == 'preview') {
      suggested = 'business-$suggested';
    }
    final form = GlobalKey<FormState>();
    var slug = suggested;
    final result = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        scrollable: true,
        title: Text(t('Create website', 'Créer le site')),
        content: Form(
          key: form,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                r['name'],
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              Text("Standard #1 · ${label(r['category'])}"),
              const SizedBox(height: 12),
              Text(
                t(
                  'Starts in private test mode. Uses this profile, public services and business contact details.',
                  'Démarre en test privé avec la fiche, les services publics et les coordonnées professionnelles.',
                ),
              ),
              const SizedBox(height: 16),
              TextFormField(
                initialValue: suggested,
                autocorrect: false,
                decoration: InputDecoration(
                  labelText: t('Site name', 'Nom du site'),
                  helperText: 'pro-….allonssy.com',
                ),
                onChanged: (v) => slug = v.trim().toLowerCase(),
                validator: (_) =>
                    slug != 'preview' &&
                        RegExp(
                          r'^[a-z0-9][a-z0-9-]{1,34}[a-z0-9]$',
                        ).hasMatch(slug)
                    ? null
                    : t(
                        'Use 3–36 letters, numbers or hyphens.',
                        '3 à 36 lettres, chiffres ou tirets.',
                      ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(t('Cancel', 'Annuler')),
          ),
          FilledButton(
            onPressed: () {
              if (form.currentState!.validate()) Navigator.pop(ctx, slug);
            },
            child: Text(t('Create private site', 'Créer en test')),
          ),
        ],
      ),
    );
    if (result != null) {
      await save('admin_professional_site', {
        'p_profile': r['id'],
        'p_action': 'create',
        'p_revision': r['revision'],
        'p_slug': result,
        'p_template': 1,
      });
    }
  }

  Future<void> editSite(ProfessionalData r) async {
    final changed = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => ProfessionalSiteEditor(
          name: r['name'],
          read: () async => ProfessionalData.from(
            await Supabase.instance.client.rpc(
              'professional_site_editor',
              params: {'p_profile': r['id']},
            ),
          ),
          write: (revision, updates) async {
            await Supabase.instance.client.rpc(
              'professional_site_editor',
              params: {
                'p_profile': r['id'],
                'p_revision': revision,
                'p_updates': updates,
              },
            );
          },
        ),
      ),
    );
    if (mounted && changed == true) {
      toast(t('Website saved', 'Site enregistré'));
      await load();
    }
  }

  Widget website(ProfessionalData r) {
    final s = r['site'];
    if (s == null && !widget.admin) return const SizedBox.shrink();
    final test = s?['test'] == true;
    final on = s?['enabled'] == true;
    final disabled = r['disabled'] == true;
    final state = s == null
        ? t('Not created', 'Non créé')
        : disabled
        ? t('Blocked', 'Bloqué')
        : !on
        ? t('Off', 'Désactivé')
        : test
        ? t('Private test', 'Test privé')
        : t('Live', 'En ligne');
    final url = s == null
        ? ''
        : siteUri(
            s['slug'],
          ).replace(queryParameters: {}).toString().split('?').first;
    final publish = t('Go live', 'Publier');
    final toggleTitle = on
        ? t('Turn off', 'Désactiver')
        : t('Turn on', 'Activer');
    return Container(
      margin: const EdgeInsets.only(top: 12, bottom: 4),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xfff4f8f8),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 10,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              heading(t('Website', 'Site web')),
              tag(state, good: on && !test && !disabled, warning: on && test),
              Text(
                'Standard #1',
                style: TextStyle(color: Colors.blueGrey.shade700),
              ),
            ],
          ),
          if (s != null) ...[
            const SizedBox(height: 8),
            selectable(url),
            if (test && s['code'] != null)
              selectable("${t('Test code', 'Code test')} · ${s['code']}"),
            if (!on)
              Text(
                test
                    ? t('Private when enabled', 'Test privé à l’activation')
                    : t('Public when enabled', 'Public à l’activation'),
              ),
          ],
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            runSpacing: 4,
            children: [
              if (s == null)
                FilledButton.tonal(
                  onPressed: busy || disabled ? null : () => createSite(r),
                  child: Text(t('Create website', 'Créer le site')),
                ),
              if (s != null && !disabled)
                FilledButton.icon(
                  onPressed: busy ? null : () => editSite(r),
                  icon: const Icon(Icons.edit_outlined, size: 16),
                  label: Text(t('Edit website', 'Modifier le site')),
                ),
              if (on && !disabled)
                FilledButton.tonal(
                  onPressed: () => openSite(r),
                  child: Text(
                    test
                        ? t('Open test site', 'Ouvrir le test')
                        : t('Open website', 'Ouvrir le site'),
                  ),
                ),
              if (widget.admin && s != null && !disabled) ...[
                if (test && on)
                  FilledButton(
                    onPressed: busy
                        ? null
                        : () => siteAction(
                            r,
                            'live',
                            publish,
                            t(
                              'Publish the website, services and business contact details publicly without a code? The directory listing stays separate.',
                              'Publier le site, ses services et ses coordonnées sans code ? La visibilité dans l’annuaire reste indépendante.',
                            ),
                          ),
                    child: Text(publish),
                  ),
                if (!test)
                  OutlinedButton(
                    onPressed: busy
                        ? null
                        : () => siteAction(
                            r,
                            'test',
                            t('Return to test', 'Repasser en test'),
                            t(
                              'Require private access again?',
                              'Rétablir l’accès privé ?',
                            ),
                          ),
                    child: Text(t('Return to test', 'Repasser en test')),
                  ),
                OutlinedButton(
                  onPressed: busy
                      ? null
                      : () => siteAction(
                          r,
                          on ? 'off' : 'on',
                          toggleTitle,
                          on
                              ? t(
                                  'Close this website while retaining its settings?',
                                  'Fermer le site en conservant ses paramètres ?',
                                )
                              : test
                              ? t(
                                  'Enable the private website?',
                                  'Activer le site privé ?',
                                )
                              : t(
                                  'Reopen the public website without a code?',
                                  'Rouvrir le site public sans code ?',
                                ),
                        ),
                  child: Text(toggleTitle),
                ),
              ],
              if (widget.admin)
                TextButton.icon(
                  onPressed: () => demoManager(r['category']),
                  icon: const Icon(Icons.open_in_new, size: 16),
                  label: Text(t('Template demo', 'Démo du modèle')),
                ),
            ],
          ),
        ],
      ),
    );
  }

  Widget card(ProfessionalData r) {
    final claims = list(r['claims']).length;
    final offers = list(r['services']).length;
    return Card(
      key: ValueKey(r['id']),
      elevation: 0,
      margin: const EdgeInsets.only(bottom: 14),
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: const BorderSide(color: Color(0xffdce6e4)),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 16, 18, 6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        r['name'],
                        style: const TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w800,
                          color: ink,
                        ),
                      ),
                      Text(
                        join([r['city'], r['zipcode'], r['phone']]),
                        style: const TextStyle(color: Color(0xff546965)),
                      ),
                    ],
                  ),
                ),
                if (widget.admin)
                  Tooltip(
                    message: t('Show on Allonssy', 'Afficher sur Allonssy'),
                    child: Switch(
                      value: shown(r),
                      onChanged: busy || r['disabled'] == true
                          ? null
                          : (v) => toggle(r, v),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                tag(
                  r['disabled'] == true
                      ? t('Account disabled', 'Compte désactivé')
                      : shown(r)
                      ? t('Listed on Allonssy', 'Publié sur Allonssy')
                      : t('Hidden', 'Masqué'),
                  good: shown(r),
                ),
                if (widget.admin)
                  tag(
                    r['owner_id'] != null
                        ? "${t('Owner', 'Propriétaire')} · ${r['owner_name'] ?? '—'}"
                        : t('Unclaimed', 'Non revendiqué'),
                    good: r['owner_id'] != null,
                  ),
                if (claims > 0)
                  tag("$claims ${t('pending', 'en attente')}", warning: true),
                if (r['origin'] == 'seed') tag(t('Seeded', 'Préchargé')),
                if (r['origin'] == 'Muse') tag('Muse'),
              ],
            ),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: const Color(0xffeef7f5),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  heading(
                    join([label(r['category']), label(r['specialty'])]).isEmpty
                        ? t('Services', 'Services')
                        : join([label(r['category']), label(r['specialty'])]),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    r['description'] ??
                        t('No service description', 'Aucune description'),
                  ),
                ],
              ),
            ),
            website(r),
            ExpansionTile(
              key: PageStorageKey("offers-${r['id']}"),
              tilePadding: EdgeInsets.zero,
              shape: const Border(),
              collapsedShape: const Border(),
              title: heading(
                "${t('Service offers', 'Offres de services')} · $offers",
              ),
              children: [services(r)],
            ),
            ExpansionTile(
              key: PageStorageKey("details-${r['id']}"),
              tilePadding: EdgeInsets.zero,
              shape: const Border(),
              collapsedShape: const Border(),
              title: heading(
                widget.admin
                    ? t('Ownership & claims', 'Propriétaire et demandes')
                    : t('Business details', 'Coordonnées'),
              ),
              childrenPadding: const EdgeInsets.only(bottom: 14),
              children: [details(r)],
            ),
          ],
        ),
      ),
    );
  }

  bool matches(ProfessionalData r) {
    if (category != 'all' && category != r['category']) return false;
    if (specialty != 'all' && specialty != r['specialty']) return false;
    if (city != 'all' && city != r['city']) return false;
    if (visibility == 'listed' && !shown(r)) return false;
    if (visibility == 'hidden' && shown(r)) return false;
    final site = r['site'];
    if (visibility == 'none' && site != null) return false;
    if (visibility == 'off' &&
        (site?['enabled'] != false || r['disabled'] == true)) {
      return false;
    }
    if ((visibility == 'test' || visibility == 'live') &&
        (site?['enabled'] != true ||
            r['disabled'] == true ||
            site['test'] != (visibility == 'test'))) {
      return false;
    }
    if (visibility == 'offers' && list(r['services']).isEmpty) return false;
    if (visibility == 'seed' && r['origin'] != 'seed') return false;
    if (visibility == 'muse' && r['origin'] != 'Muse') return false;
    if (ownership == 'open' && r['unclaimed'] != true) return false;
    if (ownership == 'owned' && r['owner_id'] == null) return false;
    if (ownership == 'pending' && list(r['claims']).isEmpty) return false;
    final q = normalized(search.text);
    return q.isEmpty ||
        normalized(
          join([
            r['name'],
            r['owner_name'],
            r['site']?['slug'],
            r['owner_email'],
            r['phone'],
            r['city'],
            r['zipcode'],
            r['address'],
            r['siret'],
            r['description'],
            r['details'],
            label(r['category']),
            label(r['specialty']),
            for (final item in list(r['services']))
              join([item['name'], item['text']]),
          ]),
        ).contains(q);
  }

  void change(VoidCallback apply) {
    setState(apply);
    if (scroll.hasClients) scroll.jumpTo(0);
  }

  Widget dropdown(
    String value,
    Map<String, String> labels,
    ValueChanged<String> apply,
  ) => SizedBox(
    width: 214,
    child: DropdownButton<String>(
      isExpanded: true,
      borderRadius: BorderRadius.circular(14),
      value: value,
      items: [
        for (final e in labels.entries)
          DropdownMenuItem(
            value: e.key,
            child: Text(
              e.value,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 14,
                color: ink,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        if (!labels.containsKey(value))
          DropdownMenuItem(
            value: value,
            child: Text(value, overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: (v) {
        if (v != null) change(() => apply(v));
      },
    ),
  );
  Widget filters(List<ProfessionalData> rows) {
    List<String> options(String field) =>
        rows
            .where(
              (r) =>
                  field != 'specialty' ||
                  category == 'all' ||
                  r['category'] == category,
            )
            .map((r) => r[field])
            .whereType<String>()
            .where((s) => s.isNotEmpty)
            .toSet()
            .toList()
          ..sort();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 14),
        TextField(
          controller: search,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            filled: true,
            fillColor: Colors.white,
            prefixIcon: const Icon(Icons.search),
            hintText: t(
              'Business, service, owner, phone or postcode',
              'Entreprise, service, propriétaire, téléphone ou code postal',
            ),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
            suffixIcon: IconButton(
              tooltip: t('Clear search', 'Effacer la recherche'),
              onPressed: () => change(search.clear),
              icon: const Icon(Icons.clear),
            ),
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 12,
          children: [
            dropdown(
              category,
              {
                'all': t('All categories', 'Toutes les catégories'),
                for (final k in options('category')) k: label(k),
              },
              (v) {
                category = v;
                specialty = 'all';
              },
            ),
            dropdown(specialty, {
              'all': t('All specialties', 'Toutes les spécialités'),
              for (final k in options('specialty')) k: label(k),
            }, (v) => specialty = v),
            dropdown(city, {
              'all': t('All towns', 'Toutes les villes'),
              for (final k in options('city')) k: k,
            }, (v) => city = v),
            dropdown(visibility, {
              'all': t('All listings', 'Toutes les fiches'),
              'listed': t('Listed', 'Publiées'),
              'hidden': t('Hidden', 'Masquées'),
              'none': t('No website', 'Sans site'),
              'test': t('Website in test', 'Site en test'),
              'live': t('Live website', 'Site en ligne'),
              'off': t('Website off', 'Site désactivé'),
              'offers': t('With service offers', 'Avec offres de services'),
              'seed': t('Seeded', 'Préchargées'),
              'muse': 'Muse',
            }, (v) => visibility = v),
          ],
        ),
        Wrap(
          spacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            for (final e in {
              'all': t('All', 'Tous'),
              'open': t('Unclaimed', 'Non revendiqués'),
              'pending': t('Pending claims', 'Demandes en attente'),
              'owned': t('Assigned', 'Attribués'),
            }.entries)
              ChoiceChip(
                label: Text(e.value),
                showCheckmark: false,
                selected: e.key == ownership,
                onSelected: (_) => change(() => ownership = e.key),
              ),
            TextButton(
              onPressed: () => change(() {
                ownership = category = specialty = city = visibility = 'all';
                search.clear();
              }),
              child: Text(t('Clear filters', 'Réinitialiser')),
            ),
          ],
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final rows = list(data?['rows']);
    final visible = rows.where(matches).toList();
    final totals = <String, int>{
      t('Listed', 'Publiées'): rows.where(shown).length,
      t('Hidden', 'Masquées'): rows.where((r) => !shown(r)).length,
      if (widget.admin)
        t('Unclaimed', 'Non revendiquées'): rows
            .where((r) => r['unclaimed'] == true)
            .length,
      if (widget.admin)
        t('Pending claims', 'Demandes en attente'): rows.fold(
          0,
          (n, r) => n + list(r['claims']).length,
        ),
    };
    return RefreshIndicator(
      onRefresh: load,
      child: LayoutBuilder(
        builder: (context, c) {
          final pad =
              12.0 + ((c.maxWidth - 1050).clamp(0, double.infinity)) / 2;
          return ListView.builder(
            controller: scroll,
            physics: const AlwaysScrollableScrollPhysics(),
            padding: EdgeInsets.symmetric(horizontal: pad, vertical: 12),
            itemCount: visible.length + 1,
            itemBuilder: (_, index) {
              if (index > 0) return card(visible[index - 1]);
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: ink,
                      borderRadius: BorderRadius.circular(18),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: FittedBox(
                                alignment: Alignment.centerLeft,
                                fit: BoxFit.scaleDown,
                                child: Text(
                                  "${t('Professionals', 'Professionnels')} · ${data == null ? '—' : rows.length}",
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w800,
                                    fontSize: 23,
                                    color: Colors.white,
                                  ),
                                ),
                              ),
                            ),
                            if (widget.admin)
                              TextButton(
                                onPressed: () => demoManager(),
                                style: TextButton.styleFrom(
                                  foregroundColor: Colors.white,
                                  backgroundColor: teal,
                                  tapTargetSize:
                                      MaterialTapTargetSize.shrinkWrap,
                                  minimumSize: const Size(54, 34),
                                  visualDensity: VisualDensity.compact,
                                ),
                                child: Text(t('Demo', 'Démo')),
                              ),
                          ],
                        ),
                        if (data != null) ...[
                          Text(
                            "${data!['updated']} Paris · ${t('Updates every minute', 'Actualisation chaque minute')}",
                            style: const TextStyle(color: Color(0xffc2e9dc)),
                          ),
                          const SizedBox(height: 14),
                          Wrap(
                            spacing: 16,
                            runSpacing: 10,
                            children: [
                              for (final e in totals.entries)
                                SizedBox(
                                  width: c.maxWidth >= 820 ? 178 : 118,
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        '${e.value}',
                                        style: const TextStyle(
                                          fontSize: 24,
                                          fontWeight: FontWeight.w800,
                                          color: Color(0xffffd66b),
                                        ),
                                      ),
                                      Text(
                                        e.key,
                                        style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 13,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (loading || busy) const LinearProgressIndicator(),
                  if (error)
                    TextButton(
                      onPressed: load,
                      child: Text(
                        t(
                          'Unable to load. Retry',
                          'Chargement impossible. Réessayer',
                        ),
                      ),
                    ),
                  if (data != null) ...[
                    if (widget.admin) filters(rows),
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: Text(
                        "${visible.length} / ${rows.length} · ${t('Professional listings', 'Fiches professionnelles')}",
                      ),
                    ),
                    if (visible.isEmpty)
                      Text(
                        t(
                          'No matching professionals.',
                          'Aucun professionnel correspondant.',
                        ),
                      ),
                  ],
                ],
              );
            },
          );
        },
      ),
    );
  }
}
