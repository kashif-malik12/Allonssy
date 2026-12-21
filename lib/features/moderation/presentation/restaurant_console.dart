import 'dart:math' show Random;
import 'dart:async';
import 'dart:convert' show utf8;
import 'package:crypto/crypto.dart' show sha256;
import 'package:flutter/services.dart';
import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

typedef RestaurantData = Map<String, dynamic>;
const _ink = Color(0xff103c39), _teal = Color(0xff08786d);
String _norm(Object? value) {
  var s = (value ?? '').toString().toLowerCase().trim();
  for (final group in ['eéèêë', 'aàâä', 'iîï', 'oôö', 'uûüù', 'cç']) {
    s = s.replaceAll(RegExp('[$group]'), group[0]);
  }
  return s.replaceAll(RegExp(r'[^a-z0-9]+'), '');
}

List<RestaurantData> _list(dynamic data) =>
    (data as List? ?? []).cast<RestaurantData>();
String _source(RestaurantData item) => item['origin'] == 'native'
    ? (item['active'] == true ? 'native' : 'paused')
    : (item['active'] == true ? 'synced' : 'only');

class RestaurantConsole extends StatefulWidget {
  const RestaurantConsole({
    super.key,
    this.admin = false,
    this.revision = 0,
    this.fetch,
    this.mutate,
  });
  final bool admin;
  final int revision;
  final Future<RestaurantData> Function()? fetch;
  final Future<void> Function(String, RestaurantData)? mutate;
  @override
  State<RestaurantConsole> createState() => _RestaurantConsoleState();
}

class _RestaurantConsoleState extends State<RestaurantConsole> {
  final search = TextEditingController();
  String ownership = 'all', channel = 'all';
  RestaurantData? data;
  bool busy = false, failed = false, loading = false;
  int request = 0;
  late final Timer timer;
  String t(String en, String fr) =>
      Localizations.localeOf(context).languageCode == 'fr' ? fr : en;
  String get off => t('Off', 'Désactivé');
  String get on => t('On', 'Activé');
  Map<String, String> get sources => {
    'native': t('Native · active', 'Natifs · actifs'),
    'synced': t('Synced · active', 'Synchro · actifs'),
    'only': t('POS only', 'Caisse seule'),
    'paused': t('Native · inactive', 'Natifs · inactifs'),
  };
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
  void didUpdateWidget(RestaurantConsole oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.revision != widget.revision) {
      load();
    }
  }

  @override
  void dispose() {
    timer.cancel();
    search.dispose();
    super.dispose();
  }

  Future<void> load() async {
    final id = ++request;
    setState(() {
      loading = true;
      failed = false;
    });
    try {
      final result = widget.fetch == null
          ? await Supabase.instance.client.rpc('restaurant_console')
          : await widget.fetch!();
      if (mounted && id == request) {
        setState(() {
          data = RestaurantData.from(result);
          loading = false;
        });
      }
    } catch (_) {
      if (mounted && id == request) {
        setState(() {
          failed = true;
          loading = false;
          data = null;
        });
      }
    }
  }

  void toast(String message) {
    if (mounted) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message)));
    }
  }

  Future<void> write(String fn, RestaurantData params) async {
    if (busy || !mounted) return;
    setState(() => busy = true);
    try {
      if (widget.mutate != null) {
        await widget.mutate!(fn, params);
      } else {
        await Supabase.instance.client.rpc(fn, params: params);
      }
      toast(t('Saved', 'Enregistré'));
    } catch (e) {
      toast(
        e is PostgrestException &&
                (e.code == '23505' || e.message == 'Invalid subdomain')
            ? t(
                'That subdomain is reserved or taken. Choose another.',
                'Ce sous-domaine est réservé ou utilisé. Choisissez-en un autre.',
              )
            : e is PostgrestException && e.message == 'Assign an owner first'
            ? t(
                'Assign an owner before activation.',
                'Attribuez un propriétaire avant activation.',
              )
            : e is PostgrestException && e.message == 'Open orders'
            ? t(
                'Close open orders before changing mode.',
                'Terminez les commandes en cours avant de changer de mode.',
              )
            : t(
                'Change failed. Check the refreshed details and try again.',
                'Modification refusée. Vérifiez les données actualisées.',
              ),
      );
    } finally {
      if (mounted) {
        setState(() => busy = false);
        await load();
      }
    }
  }

  Future<bool> confirm(String title, String message, String action) async =>
      await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(title),
          scrollable: true,
          content: Text(message),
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
  Future<void> change(
    RestaurantData r,
    RestaurantData changes,
    String message,
  ) async {
    if (await confirm(r['name'], message, t('Apply', 'Appliquer'))) {
      await write('restaurant_controls', {
        'p_profile': r['id'],
        'p_revision': r['revision'],
        'p_changes': changes,
      });
    }
  }

  Future<void> assign(RestaurantData r, {RestaurantData? claim}) async {
    final eligible = _list(data?['accounts']);
    String query = '';
    final person = await showDialog<RestaurantData>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) {
          final choices =
              eligible
                  .where(
                    (a) =>
                        (claim == null || claim['user'] == a['id']) &&
                        _norm(
                          "${a['name']} ${a['email']} ${a['phone'] ?? ''}",
                        ).contains(_norm(query)),
                  )
                  .toList()
                ..sort(
                  (a, b) =>
                      (b['id'] == r['linked_id'] ? 1 : 0) -
                      (a['id'] == r['linked_id'] ? 1 : 0),
                );
          return AlertDialog(
            title: Text(
              t('Assign a verified account', 'Attribuer un compte vérifié'),
            ),
            content: SizedBox(
              width: 470,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (claim == null)
                    TextField(
                      decoration: InputDecoration(
                        hintText: t('Name or email', 'Nom ou e-mail'),
                        prefixIcon: const Icon(Icons.search),
                      ),
                      onChanged: (v) => update(() => query = v),
                    ),
                  if (choices.isEmpty)
                    Text(
                      t(
                        'No eligible verified account found.',
                        'Aucun compte vérifié disponible.',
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
                          subtitle: Text(
                            [
                              a['email'],
                              a['phone'],
                              if (a['id'] == r['linked_id'])
                                t(
                                  'Existing POS account',
                                  'Compte caisse actuel',
                                ),
                            ].whereType<String>().join('\n'),
                          ),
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
    final who = "${person['name']} · ${person['email']}";
    if (await confirm(
      r['name'],
      t(
        'Assign ownership to $who? This approves the listing, gives this account menu and linked POS access, and declines other pending claims.',
        'Attribuer la propriété à $who ? Le compte pourra gérer la carte et la caisse liée. Les autres demandes en attente seront refusées.',
      ),
      t('Confirm assignment', 'Confirmer l’attribution'),
    )) {
      await write('admin_assign_restaurant', {
        'p_profile': r['id'],
        'p_user': person['id'],
        'p_claim': claim?['id'],
      });
    }
  }

  Future<void> edit(RestaurantData r, [RestaurantData? item]) async {
    var name = item?['name']?.toString() ?? '';
    var price = item?['price']?.toString() ?? '';
    bool active = item?['available'] ?? true;
    final form = GlobalKey<FormState>();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) => AlertDialog(
          title: Text(t('Allonssy product', 'Produit Allonssy')),
          content: SingleChildScrollView(
            child: Form(
              key: form,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    t(
                      'Only on Allonssy. This never updates the POS.',
                      'Uniquement sur Allonssy. Aucun envoi vers la caisse.',
                    ),
                  ),
                  TextFormField(
                    initialValue: name,
                    maxLength: 120,
                    decoration: InputDecoration(
                      labelText: t('Product name', 'Nom du produit'),
                    ),
                    onChanged: (v) => name = v,
                    validator: (v) =>
                        v!.trim().isEmpty ? t('Required', 'Obligatoire') : null,
                  ),
                  TextFormField(
                    initialValue: price,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: InputDecoration(
                      labelText: t('Price (€)', 'Prix (€)'),
                    ),
                    onChanged: (v) => price = v,
                    validator: (v) =>
                        RegExp(r'^\d{1,5}([.,]\d{1,2})?$').hasMatch(v!.trim())
                        ? null
                        : t('Check the price', 'Vérifiez le prix'),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    value: active,
                    title: Text(t('Available', 'Disponible')),
                    onChanged: (v) => update(() => active = v),
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(t('Cancel', 'Annuler')),
            ),
            FilledButton(
              onPressed: () {
                if (form.currentState!.validate()) Navigator.pop(ctx, true);
              },
              child: Text(t('Save', 'Enregistrer')),
            ),
          ],
        ),
      ),
    );
    if (ok == true) {
      await write('restaurant_native_product', {
        'p_profile': r['id'],
        'p_item': item?['id'],
        'p_name': name.trim(),
        'p_price': double.parse(price.trim().replaceAll(',', '.')),
        'p_active': active,
      });
    }
  }

  Future<void> catalog(RestaurantData r, String initial) async {
    var selected = initial;
    final items = _list(r['products']);
    final result = await showDialog<RestaurantData>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) {
          final rows = items.where((p) => _source(p) == selected).toList();
          return AlertDialog(
            insetPadding: const EdgeInsets.all(14),
            title: Text(r['name']),
            content: SizedBox(
              width: 570,
              height: 470,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  DropdownButton<String>(
                    isExpanded: true,
                    value: selected,
                    items: [
                      for (final e in sources.entries)
                        DropdownMenuItem(
                          value: e.key,
                          child: Text(
                            "${e.value} (${items.where((i) => _source(i) == e.key).length})",
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: (v) => update(() => selected = v!),
                  ),
                  if (selected == 'only' || selected == 'synced')
                    Text(
                      t(
                        'Managed in the POS. Only available items in live mode can sync.',
                        'Géré en caisse. Seuls les produits disponibles en mode réel sont synchronisés.',
                      ),
                    ),
                  Expanded(
                    child: rows.isEmpty
                        ? Center(
                            child: Text(
                              t('No products here', 'Aucun produit ici'),
                            ),
                          )
                        : ListView.builder(
                            itemCount: rows.length,
                            itemBuilder: (_, i) {
                              final p = rows[i];
                              final native = p['origin'] == 'native';
                              return ListTile(
                                contentPadding: EdgeInsets.zero,
                                title: Text(p['name'] ?? '—'),
                                subtitle: Text(
                                  "${p['price'] ?? '—'} € · ${p['available'] == true ? t('Available', 'Disponible') : t('Unavailable', 'Indisponible')}",
                                ),
                                trailing: native
                                    ? const Icon(Icons.edit_outlined)
                                    : null,
                                onTap: native
                                    ? () => Navigator.pop(ctx, p)
                                    : null,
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
                child: Text(t('Close', 'Fermer')),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(ctx, <String, dynamic>{}),
                child: Text(t('Add on Allonssy', 'Ajouter sur Allonssy')),
              ),
            ],
          );
        },
      ),
    );
    if (result != null && mounted) {
      await edit(r, result.isEmpty ? null : result);
    }
  }

  Widget badge(String s, {bool good = false}) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(9),
      color: good ? const Color(0xffd9f4e9) : const Color(0xfff0f3f5),
    ),
    child: Text(
      s,
      style: TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w700,
        color: good ? _teal : const Color(0xff4b5964),
      ),
    ),
  );
  Widget link(String title, Uri url, IconData icon) => TextButton.icon(
    onPressed: () async {
      if (!await launchUrl(url, webOnlyWindowName: '_blank')) {
        toast(t('Cannot open link', 'Lien indisponible'));
      }
    },
    icon: Icon(icon, size: 17),
    label: Text(title),
  );
  Widget toggle(
    RestaurantData r,
    String key,
    String title,
    String hint, {
    bool enabled = true,
  }) {
    final value = r[key] == true;
    return SwitchListTile.adaptive(
      contentPadding: EdgeInsets.zero,
      title: Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
      subtitle: Text(hint),
      value: value,
      onChanged: busy || !enabled
          ? null
          : (v) => change(r, {key: v}, '$title → ${v ? on : off}\n$hint'),
    );
  }

  String newDemoRoom() {
    final random = Random.secure();
    return List.generate(
      16,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
  }

  late String demoRoom = newDemoRoom();
  Uri demoUrl(int id, bool web) => Uri.https(
    web ? 'web-preview.allonssy.com' : 'pos-preview.allonssy.com',
    web ? '/' : '/pos',
    {'template': '$id'},
  ).replace(fragment: 'demo=$demoRoom');
  Uri customerDemoUrl(int id) => Uri.https('web-preview.allonssy.com', '/', {
    'template': '$id',
    'customer': '1',
  }).replace(fragment: 'guest=${sha256.convert(utf8.encode(demoRoom))}');
  List<RestaurantData> layouts(bool web) =>
      _list(data?[web ? 'website_templates' : 'templates']);
  String templateName(RestaurantData row, bool web) {
    final id = row[web ? 'website_template_id' : 'template_id'];
    return layouts(web).where((tpl) => tpl['id'] == id).firstOrNull?['name'] ??
        '#$id';
  }

  Widget templateLinks(int id, bool web) => Wrap(
    spacing: 6,
    children: [
      link(
        web ? t('Website demo', 'Démo site') : t('POS demo', 'Démo caisse'),
        demoUrl(id, web),
        Icons.open_in_new,
      ),
      TextButton.icon(
        icon: const Icon(Icons.copy, size: 16),
        label: Text(
          web
              ? t('Copy customer link', 'Copier le lien client')
              : t('Copy POS link', 'Copier le lien caisse'),
        ),
        onPressed: () async {
          await Clipboard.setData(
            ClipboardData(
              text: (web ? customerDemoUrl(id) : demoUrl(id, false)).toString(),
            ),
          );
          if (mounted) toast(t('Demo link copied', 'Lien copié'));
        },
      ),
    ],
  );
  Future<void> demos() => showDialog<void>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, refresh) => AlertDialog(
        scrollable: true,
        title: Text(t('Template demos', 'Démos des modèles')),
        content: SizedBox(
          width: 430,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                t(
                  'Open the POS here. Use Copy customer link to share just the website. Orders appear in this POS. Keep the POS link private.',
                  'Ouvrez la caisse ici. Utilisez « Copier le lien client » pour partager uniquement le site. Les commandes arrivent dans cette caisse. Gardez le lien de caisse privé.',
                ),
              ),
              const SizedBox(height: 8),
              Text(
                "${t('Demo', 'Démo')} · ${demoRoom.substring(0, 6).toUpperCase()}",
                style: const TextStyle(
                  color: _teal,
                  fontWeight: FontWeight.bold,
                ),
              ),
              for (final web in [true, false])
                for (final tpl in layouts(web)) ...[
                  const Divider(height: 28),
                  Text(
                    "${web ? t('Website', 'Site web') : t('POS', 'Caisse')} · ${tpl['name']}",
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      color: _ink,
                    ),
                  ),
                  templateLinks(tpl['id'], web),
                ],
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => refresh(() => demoRoom = newDemoRoom()),
            child: Text(t('New link pair', 'Nouveaux liens')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(t('Close', 'Fermer')),
          ),
        ],
      ),
    ),
  );
  bool created(RestaurantData r, bool pos) =>
      r['store'] != null && r[pos ? 'pos_created' : 'website_created'] != false;
  Future<void> setup([RestaurantData? initial, bool web = false]) async {
    final templates = layouts(web);
    final templateKey = web ? 'website_template_id' : 'template_id';
    if (templates.isEmpty) return;
    final options = _list(
      data?['rows'],
    ).where((r) => !created(r, !web)).toList();
    final existing = initial != null && created(initial, !web);
    RestaurantData? chosen = initial;
    int selected = initial?[templateKey] ?? templates.first['id'];
    String slug = initial?['slug'] ?? _norm(initial?['name']);
    String address = initial?['address'] ?? '';
    final form = GlobalKey<FormState>();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) => AlertDialog(
          insetPadding: const EdgeInsets.all(14),
          scrollable: true,
          title: Text(
            web && existing
                ? t('Website template', 'Modèle du site')
                : web
                ? t('Create test website', 'Créer un site test')
                : existing
                ? t('POS template', 'Modèle de caisse')
                : t('Create test POS', 'Créer une caisse test'),
          ),
          content: SizedBox(
            width: 470,
            child: Form(
              key: form,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (initial == null)
                    DropdownButtonFormField<String>(
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Restaurant',
                      ),
                      items: [
                        for (final option in options)
                          DropdownMenuItem(
                            value: option['id'] as String,
                            child: Text(
                              option['name'],
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                      ],
                      onChanged: (v) => update(() {
                        chosen = options.firstWhere((r) => r['id'] == v);
                        slug = chosen!['slug'] ?? _norm(chosen!['name']);
                        selected =
                            chosen![templateKey] ?? templates.first['id'];
                        address = chosen!['address'] ?? '';
                      }),
                      validator: (v) => v == null
                          ? t('Select a listing', 'Choisir une fiche')
                          : null,
                    )
                  else
                    Text(
                      initial['name'],
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  DropdownButtonFormField<int>(
                    key: ValueKey(chosen?['id']),
                    initialValue: selected,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: t('Template', 'Modèle'),
                    ),
                    items: [
                      for (final tpl in templates)
                        DropdownMenuItem(
                          value: tpl['id'] as int,
                          child: Text(tpl['name']),
                        ),
                    ],
                    onChanged: (v) => update(() => selected = v!),
                  ),
                  templateLinks(selected, web),
                  if (chosen?['store'] == null) ...[
                    TextFormField(
                      key: ValueKey("slug-${chosen?['id']}"),
                      initialValue: slug,
                      autocorrect: false,
                      decoration: InputDecoration(
                        labelText: t('Subdomain', 'Sous-domaine'),
                        suffixText: '.allonssy.com',
                      ),
                      onChanged: (v) => slug = v.toLowerCase().trim(),
                      validator: (_) =>
                          RegExp(
                            r'^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$',
                          ).hasMatch(slug)
                          ? null
                          : t(
                              'Use 3–40 letters, numbers or hyphens',
                              '3 à 40 lettres, chiffres ou tirets',
                            ),
                    ),
                    TextFormField(
                      key: ValueKey("addr-${chosen?['id']}"),
                      initialValue: address,
                      decoration: InputDecoration(
                        labelText: t('Street address', 'Adresse'),
                      ),
                      onChanged: (v) => address = v.trim(),
                      validator: (_) => address.trim().length < 2
                          ? t('Required', 'Obligatoire')
                          : null,
                    ),
                    const SizedBox(height: 12),
                  ] else
                    Text(
                      '$slug.allonssy.com',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  if (!existing)
                    Text(
                      web
                          ? t(
                              'Starts as a private test website. Publish it later with Go live · Website. The POS stays unchanged.',
                              'Site privé en mode test. Utilisez Publier le site pour le rendre public. La caisse reste inchangée.',
                            )
                          : t(
                              'Starts in test mode with simulated sales. The website stays unchanged.',
                              'La caisse démarre en test avec des ventes simulées. Le site reste inchangé.',
                            ),
                    )
                  else
                    Text(
                      t(
                        'Changes only the layout. Orders, staff, menu and mode stay unchanged.',
                        'Seule la présentation change. Commandes, équipe, carte et mode sont conservés.',
                      ),
                    ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(t('Cancel', 'Annuler')),
            ),
            FilledButton(
              onPressed: () {
                if (form.currentState!.validate()) Navigator.pop(ctx, true);
              },
              child: Text(
                web && existing
                    ? t(
                        'Assign website template',
                        'Attribuer le modèle du site',
                      )
                    : web
                    ? t('Create test website', 'Créer un site test')
                    : existing
                    ? t('Assign template', 'Attribuer le modèle')
                    : t('Create test POS', 'Créer la caisse'),
              ),
            ),
          ],
        ),
      ),
    );
    if (ok != true || chosen == null || !mounted) return;
    final r = chosen!;
    await write(
      web
          ? (existing ? 'admin_assign_website_template' : 'admin_setup_website')
          : 'admin_setup_pos',
      {
        'p_profile': r['id'],
        'p_template': selected,
        'p_slug': slug,
        'p_address': address,
        'p_revision': r['revision'],
      },
    );
    if (mounted &&
        !existing &&
        _list(
          data?['rows'],
        ).any((item) => item['slug'] == slug && item['id'] == r['id'])) {
      setState(() {
        ownership = channel = 'all';
        search.text = slug;
      });
    }
  }

  Widget selectable(String text) => SelectionArea(child: Text(text));
  Widget controls(RestaurantData r) {
    final linked = r['store'] != null, live = r['live'] == true;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        toggle(
          r,
          'listed',
          t('Show on Allonssy', 'Afficher sur Allonssy'),
          t(
            'Controls the listing and its products. The standalone website is separate.',
            'Contrôle la fiche et ses produits. Le site indépendant est séparé.',
          ),
        ),
        if (linked) ...[
          if (created(r, true))
            toggle(
              r,
              'sync',
              t('Sync POS → Allonssy', 'Synchroniser caisse → Allonssy'),
              live
                  ? t(
                      'Publishes available POS items. Turning off hides synced items only.',
                      'Publie les produits disponibles. Désactiver masque uniquement les produits synchronisés.',
                    )
                  : t(
                      'Disabled in test mode. Native products stay independent.',
                      'Indisponible en test. Les produits natifs restent indépendants.',
                    ),
              enabled: live && r['enabled'] == true,
            ),
          if (widget.admin) ...[
            const Divider(),
            if (created(r, false))
              toggle(
                r,
                'website',
                channelIsLive(r, false)
                    ? t('Website · Live', 'Site · En ligne')
                    : t('Website · Test mode', 'Site · Mode test'),
                "${r['slug']}.allonssy.com",
              ),
            if (created(r, true))
              toggle(
                r,
                'pos',
                live
                    ? t('POS · Live', 'Caisse · En ligne')
                    : t('POS · Test mode', 'Caisse · Mode test'),
                t(
                  'Real sales require the owner password. Online checkout needs matching modes.',
                  'Mot de passe obligatoire pour la caisse réelle. Les deux modes doivent correspondre pour les commandes en ligne.',
                ),
              ),
            if (created(r, true) && created(r, false))
              Wrap(
                spacing: 8,
                children: [
                  for (final v in [false, true])
                    OutlinedButton(
                      onPressed: busy || (r['website'] == v && r['pos'] == v)
                          ? null
                          : () => change(
                              r,
                              {'website': v, 'pos': v},
                              t(
                                'Website and POS → ${v ? on : off}. Allonssy remains unchanged.',
                                'Site et caisse → ${v ? on : off}. Allonssy reste inchangé.',
                              ),
                            ),
                      child: Text(
                        v
                            ? t('Enable both', 'Activer les deux')
                            : t('Disable both', 'Désactiver les deux'),
                      ),
                    ),
                ],
              ),
          ],
        ] else
          Text(
            t(
              'No website or POS linked. Products can be created on Allonssy.',
              'Aucun site ni caisse liés. Ajoutez vos produits sur Allonssy.',
            ),
          ),
        if (widget.admin) ...[
          const Divider(),
          if (r['phone'] != null) selectable(r['phone']),
          if (created(r, false) && layouts(true).isNotEmpty)
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton.icon(
                onPressed: busy ? null : () => setup(r, true),
                icon: const Icon(Icons.language),
                label: Text(
                  t('Assign website template', 'Attribuer le modèle du site'),
                ),
              ),
            ),
          if (data?['templates'] != null && created(r, true))
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton.icon(
                onPressed: busy ? null : () => setup(r),
                icon: const Icon(Icons.point_of_sale),
                label: Text(
                  t('Assign POS template', 'Attribuer le modèle de caisse'),
                ),
              ),
            ),
          if (r['owner_id'] != null)
            selectable(
              [
                r['owner_name'],
                r['owner_email'],
                r['owner_phone'],
                if (r['verified'] == true) t('Verified', 'Vérifié'),
                if (r['assigned'] != null)
                  "${t('Assigned', 'Attribué')} · ${r['assigned']}",
                if (r['owner_login'] != null)
                  "${t('Last login', 'Dernière connexion')} · ${r['owner_login']}",
              ].whereType<String>().join('  ·  '),
            ),
          for (final claim in _list(r['claims'])) ...[
            Text(
              [
                claim['name'],
                claim['email'],
                claim['phone'],
                claim['notes'],
              ].whereType<String>().join(' · '),
            ),
            Wrap(
              children: [
                TextButton(
                  onPressed: busy ? null : () => assign(r, claim: claim),
                  child: Text(t('Review and assign', 'Vérifier et attribuer')),
                ),
                TextButton(
                  onPressed: busy
                      ? null
                      : () async {
                          if (await confirm(
                            r['name'],
                            t('Reject this claim?', 'Refuser cette demande ?'),
                            t('Reject', 'Refuser'),
                          )) {
                            await write('admin_process_business_claim', {
                              'p_claim_id': claim['id'],
                              'p_status': 'rejected',
                            });
                          }
                        },
                  child: Text(t('Reject', 'Refuser')),
                ),
              ],
            ),
          ],
          if (r['unclaimed'] == true && r['owner_id'] == null)
            Align(
              alignment: Alignment.centerLeft,
              child: FilledButton.icon(
                onPressed: busy ? null : () => assign(r),
                icon: const Icon(Icons.person_add_alt),
                label: Text(t('Assign owner', 'Attribuer un propriétaire')),
              ),
            ),
        ],
      ],
    );
  }

  Future<void> previewCode(RestaurantData row, Uri site) async {
    setState(() => busy = true);
    try {
      final code = await Supabase.instance.client.rpc<String>(
        'restaurant_preview_issue',
        params: {'p_store': row['store']},
      );
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          scrollable: true,
          title: Text(t('Private test access', 'Accès test privé')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                row['name'],
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 12),
              SelectableText(
                code,
                style: const TextStyle(
                  fontSize: 24,
                  letterSpacing: 2,
                  color: _teal,
                  fontWeight: FontWeight.bold,
                ),
              ),
              TextButton.icon(
                icon: const Icon(Icons.copy),
                label: Text(t('Copy code', 'Copier le code')),
                onPressed: () async {
                  await Clipboard.setData(ClipboardData(text: code));
                  if (!mounted) return;
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(t('Code copied', 'Code copié'))),
                  );
                },
              ),
              Text(
                t(
                  'Choose Test code on the website or POS and enter this code alone. It never expires and can only be changed on the backend. Anyone with the code can use this restaurant’s test checkout. Assigned owners can also sign in with their Allonssy email and password.',
                  'Choisissez Code test sur le site ou la caisse. Ce code suffit et ne périme jamais. Seul le serveur permet de le modifier. Toute personne ayant le code peut utiliser la caisse de test. Le propriétaire peut aussi utiliser son e-mail et son mot de passe Allonssy.',
                ),
              ),
              if (row['website'] == true && !channelIsLive(row, false))
                link(site.host, channelUrl(row, false), Icons.open_in_new),
              if (row['pos'] == true && !channelIsLive(row, true))
                link(
                  t('Open POS', 'Ouvrir la caisse'),
                  channelUrl(row, true),
                  Icons.point_of_sale,
                ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(t('Close', 'Fermer')),
            ),
          ],
        ),
      );
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            t(
              'Unable to display the code. Check ownership and test mode.',
              'Code indisponible. Vérifiez le propriétaire et le mode test.',
            ),
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  bool channelIsLive(RestaurantData r, bool pos) =>
      pos ? r['live'] == true : (r['website_live'] ?? r['live']) == true;
  Widget modeAction(RestaurantData r, bool pos) {
    if (!created(r, pos)) {
      return Expanded(
        child: OutlinedButton(
          onPressed: busy ? null : () => setup(r, !pos),
          child: Text(
            pos
                ? t('Create POS', 'Créer une caisse')
                : t('Create website', 'Créer un site'),
            textAlign: TextAlign.center,
          ),
        ),
      );
    }
    final live = channelIsLive(r, pos);
    final text = pos
        ? (live
              ? t('Test POS', 'Tester la caisse')
              : t('Go live · POS', 'Activer la caisse réelle'))
        : (live
              ? t('Test website', 'Tester le site')
              : t('Go live · Website', 'Publier le site'));
    final message = pos
        ? (live
              ? t(
                  'Use test sales and stop syncing POS items? Live history stays separate.',
                  'Passer en test et arrêter la synchronisation ? Les ventes réelles restent séparées.',
                )
              : t(
                  'Start real POS sales? The owner password stays required. Test codes will no longer open this register.',
                  'Démarrer les ventes réelles ? Le mot de passe reste obligatoire. La caisse refusera le code test.',
                ))
        : (live
              ? t(
                  'Make the website private and stop public orders?',
                  'Rendre le site privé et arrêter les commandes publiques ?',
                )
              : t(
                  'Publish the website without a password? Anyone will be able to browse the menu.',
                  'Publier le site sans mot de passe ? Le menu sera accessible à tous.',
                ));
    final other = channelIsLive(r, !pos);
    final accepting =
        other &&
        !live &&
        r[pos ? 'website' : 'pos'] == true &&
        r['orders'] == true;
    return Expanded(
      child: OutlinedButton(
        onPressed:
            busy || r[pos ? 'pos' : 'website'] != true || r['enabled'] != true
            ? null
            : () => change(
                r,
                {(pos ? 'pos_live' : 'website_live'): !live},
                '$message\n\n${accepting
                    ? t("Online orders will be real.", "Les commandes en ligne seront réelles.")
                    : !other && live
                    ? t("Online orders will be simulated.", "Les commandes en ligne seront simulées.")
                    : t("Online checkout will be paused.", "Les commandes en ligne seront suspendues.")}',
              ),
        child: Text(text, textAlign: TextAlign.center),
      ),
    );
  }

  Uri channelUrl(RestaurantData r, bool pos) {
    final path = pos ? '/pos' : '/';
    if (widget.admin && !channelIsLive(r, pos)) {
      return Uri.https('app.allonssy.com', '/restaurant_web$path', {
        'store': r['slug'],
        'admin': '1',
        'v': '2',
      });
    }
    return Uri.https("${r['slug']}.allonssy.com", path);
  }

  Widget channelButton(RestaurantData r, bool pos) {
    final linked = created(r, pos);
    final enabled =
        linked && r['enabled'] == true && r[pos ? 'pos' : 'website'] == true;
    final live = channelIsLive(r, pos);
    final title = pos ? t('POS', 'Caisse') : t('Website', 'Site web');
    final status = !linked
        ? t('Not set up', 'Non configuré')
        : !enabled
        ? off
        : live
        ? t('Live', 'En ligne')
        : t('Test mode', 'Mode test');
    final color = !enabled
        ? const Color(0xff596876)
        : live
        ? _teal
        : const Color(0xff8a4904);
    final background = !enabled
        ? const Color(0xfff0f3f6)
        : live
        ? const Color(0xffdef5eb)
        : const Color(0xffffefce);
    return Expanded(
      child: Material(
        color: background,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: !enabled
              ? null
              : () async {
                  if (!await launchUrl(
                        channelUrl(r, pos),
                        webOnlyWindowName: '_blank',
                      ) &&
                      mounted) {
                    toast(t('Cannot open link', 'Lien indisponible'));
                  }
                },
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(
                      pos ? Icons.point_of_sale : Icons.language,
                      color: color,
                      size: 17,
                    ),
                    const SizedBox(width: 5),
                    Expanded(
                      child: Text(
                        title,
                        style: TextStyle(
                          fontSize: 13,
                          color: color,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  status,
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: color,
                  ),
                ),
                if (enabled) ...[
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          pos
                              ? t('Open POS', 'Ouvrir la caisse')
                              : t('Open website', 'Ouvrir le site'),
                          style: TextStyle(
                            fontSize: 12,
                            color: color,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      const SizedBox(width: 3),
                      Icon(Icons.open_in_new, size: 14, color: color),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget tile(RestaurantData r) {
    final products = _list(r['products']);
    final linked = r['store'] != null;
    final claims = _list(r['claims']);
    final geo = [
      r['address'],
      r['postcode'],
      r['city'],
    ].whereType<String>().where((s) => s.trim().isNotEmpty).join(', ');
    final site = linked ? Uri.https("${r['slug']}.allonssy.com", '/') : null;
    final owner = r['owner_name'];
    return Card(
      key: ValueKey(r['id']),
      margin: const EdgeInsets.only(bottom: 14),
      elevation: 0,
      color: Colors.white,
      shape: RoundedRectangleBorder(
        side: const BorderSide(color: Color(0xffdce6e4)),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              r['name'],
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 19,
                fontWeight: FontWeight.w800,
                color: _ink,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              geo.isEmpty ? t('No address', 'Sans adresse') : geo,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Color(0xff536675), fontSize: 13),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                badge(
                  owner != null
                      ? "${t('Owner', 'Propriétaire')} · $owner"
                      : r['unclaimed'] == true
                      ? t('Unclaimed', 'Non revendiqué')
                      : t('Owner not recorded', 'Propriétaire inconnu'),
                  good: owner != null,
                ),
                if (claims.isNotEmpty)
                  badge("${claims.length} ${t('pending claims', 'demandes')}"),
                badge(
                  "Allonssy · ${r['visible'] == true ? t('Listed', 'Publié') : t('Hidden', 'Masqué')}",
                ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                channelButton(r, false),
                const SizedBox(width: 8),
                channelButton(r, true),
              ],
            ),
            if (widget.admin && data?['templates'] != null) ...[
              const SizedBox(height: 6),
              Row(
                children: [
                  modeAction(r, false),
                  const SizedBox(width: 8),
                  modeAction(r, true),
                ],
              ),
            ],
            if (linked && r['website'] == true)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  channelIsLive(r, false) != channelIsLive(r, true) ||
                          r['pos'] != true ||
                          r['orders'] != true
                      ? t(
                          'Menu only · Online checkout paused',
                          'Menu seul · Commandes suspendues',
                        )
                      : channelIsLive(r, false)
                      ? t(
                          'Public menu · Real orders',
                          'Menu public · Commandes réelles',
                        )
                      : t(
                          'Private menu · Test orders',
                          'Menu privé · Commandes test',
                        ),
                  style: const TextStyle(
                    fontWeight: FontWeight.w600,
                    fontSize: 12,
                    color: _ink,
                  ),
                ),
              ),

            if (linked) ...[
              const SizedBox(height: 8),
              Text(
                "${r['slug']}.allonssy.com",
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: _ink,
                ),
              ),
              for (final web in [true, false])
                if (created(r, !web))
                  Text(
                    "${web ? t('Website', 'Site web') : t('POS', 'Caisse')} · ${templateName(r, web)}${web ? '' : "  ·  ${t('Sync', 'Synchro')} ${r['sync'] == true ? on : off}"}",
                    style: const TextStyle(
                      fontSize: 12,
                      color: Color(0xff536675),
                    ),
                  ),
            ],
            if (r['linked_name'] != null)
              Text(
                "${t('Existing POS login', 'Compte caisse existant')} · ${r['linked_name']}",
              ),
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final key in ['native', 'synced', 'only'])
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 2),
                      child: Material(
                        color: key == 'only'
                            ? const Color(0xfffff4de)
                            : const Color(0xffeaf6f3),
                        borderRadius: BorderRadius.circular(12),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(12),
                          onTap: () => catalog(r, key),
                          child: Padding(
                            padding: const EdgeInsets.all(9),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  "${products.where((p) => _source(p) == key).length}",
                                  style: const TextStyle(
                                    fontSize: 22,
                                    fontWeight: FontWeight.w800,
                                    color: _ink,
                                  ),
                                ),
                                Text(
                                  sources[key]!,
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: _ink,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            if (created(r, true))
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  "${t('POS inventory', 'Catalogue caisse')} · ${products.where((p) => p['origin'] == 'pos').length} ${t('total', 'au total')} · ${products.where((p) => p['origin'] == 'pos' && p['available'] == true).length} ${t('available', 'disponibles')}",
                ),
              ),
            Wrap(
              spacing: 6,
              children: [
                TextButton.icon(
                  onPressed: () => catalog(r, 'native'),
                  icon: const Icon(Icons.restaurant_menu, size: 17),
                  label: Text(t('Products', 'Produits')),
                ),
                if (site != null &&
                    ((!channelIsLive(r, true) && r['pos'] == true) ||
                        (!channelIsLive(r, false) && r['website'] == true)))
                  if (r['owner_id'] == null &&
                      r['linked_name'] == null &&
                      r['unclaimed'] == true)
                    Text(
                      t(
                        'Private test · Assign an owner first',
                        'Test privé · Attribuez un propriétaire',
                      ),
                    )
                  else
                    FilledButton.icon(
                      onPressed:
                          busy || (r['website'] != true && r['pos'] != true)
                          ? null
                          : () => previewCode(r, site),
                      icon: const Icon(Icons.lock_outline),
                      label: Text(
                        widget.admin
                            ? t('Test code', 'Code test')
                            : t('Show test code', 'Afficher le code test'),
                      ),
                    ),
                if (r['latitude'] != null && r['longitude'] != null)
                  link(
                    t('Map', 'Carte'),
                    Uri.https('www.google.com', '/maps/search/', {
                      'api': '1',
                      'query': "${r['latitude']},${r['longitude']}",
                    }),
                    Icons.map_outlined,
                  ),
              ],
            ),
            ExpansionTile(
              key: PageStorageKey("controls-${r['id']}"),
              tilePadding: EdgeInsets.zero,
              shape: const Border(),
              collapsedShape: const Border(),
              title: Text(
                widget.admin
                    ? t('Ownership & settings', 'Propriétaire et réglages')
                    : t('Listing & sync', 'Fiche et synchronisation'),
                style: const TextStyle(
                  fontWeight: FontWeight.w700,
                  color: _teal,
                ),
              ),
              children: [controls(r)],
            ),
          ],
        ),
      ),
    );
  }

  bool match(RestaurantData r) {
    if (!_norm(
      [
        r['name'],
        r['category'],
        r['address'],
        r['phone'],
        r['city'],
        r['postcode'],
        r['slug'],
        r['owner_name'],
        r['linked_name'],
        r['owner_email'],
      ].whereType<String>().join(' '),
    ).contains(_norm(search.text))) {
      return false;
    }
    if (ownership == 'open' && r['unclaimed'] != true) return false;
    if (ownership == 'owned' && r['owner_id'] == null) return false;
    if (ownership == 'pending' && _list(r['claims']).isEmpty) return false;
    return switch (channel) {
      'linked' => created(r, true),
      'none' => !created(r, true),
      'no_site' => !created(r, false),
      'test' =>
        r['store'] != null &&
            ((created(r, false) && !channelIsLive(r, false)) ||
                (created(r, true) && !channelIsLive(r, true))),
      'live' => channelIsLive(r, false) || channelIsLive(r, true),
      'website_live' => channelIsLive(r, false),
      'pos_live' => channelIsLive(r, true),
      'shown' => r['visible'] == true,
      'hidden' => r['visible'] == false,
      'web' => r['website'] == true,
      'noweb' => r['website'] == false,
      'pos' => r['pos'] == true,
      'nopos' => r['pos'] == false,
      'sync' => r['sync'] == true,
      'native' ||
      'synced' ||
      'only' => _list(r['products']).any((item) => _source(item) == channel),
      _ => true,
    };
  }

  @override
  Widget build(BuildContext context) {
    final rows = _list(data?['rows']);
    final matches = rows.where(match);
    final filtered = [
      ...matches.where((r) => r['store'] != null),
      ...matches.where((r) => r['store'] == null),
    ];
    final linked = rows.where((r) => created(r, true)).length;
    final pending = rows.where((r) => _list(r['claims']).isNotEmpty).length;
    final open = rows.where((r) => r['unclaimed'] == true).length;
    final options = {
      'all': t('All channels', 'Tous les canaux'),
      'linked': t('POS linked', 'Caisse liée'),
      'none': t('No POS', 'Sans caisse'),
      'no_site': t('No website', 'Sans site'),
      'test': 'Test',
      'live': t('Any live channel', 'Canal en ligne'),
      'website_live': t('Live website', 'Site en ligne'),
      'pos_live': t('Live POS', 'Caisse réelle'),
      'shown': t('Listed on Allonssy', 'Publié sur Allonssy'),
      'hidden': t('Hidden on Allonssy', 'Masqué sur Allonssy'),
      'web': t('Website enabled', 'Site activé'),
      'noweb': t('Website off', 'Site désactivé'),
      'pos': t('POS enabled', 'Caisse activée'),
      'nopos': t('POS off', 'Caisse désactivée'),
      'sync': t('Sync enabled', 'Synchronisation active'),
      ...sources,
    }..remove('paused');
    return RefreshIndicator(
      onRefresh: load,
      child: LayoutBuilder(
        builder: (context, c) {
          final columns = c.maxWidth >= 1080
              ? 3
              : c.maxWidth >= 720
              ? 2
              : 1;
          final pad =
              12.0 + ((c.maxWidth - 1530).clamp(0, double.infinity)) / 2;
          return ListView.builder(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: EdgeInsets.symmetric(horizontal: pad, vertical: 12),
            itemCount: (filtered.length / columns).ceil() + 1,
            itemBuilder: (_, index) {
              if (index > 0) {
                final start = (index - 1) * columns;
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (int i = 0; i < columns; i++) ...[
                      if (i > 0) const SizedBox(width: 14),
                      Expanded(
                        child: start + i < filtered.length
                            ? tile(filtered[start + i])
                            : const SizedBox.shrink(),
                      ),
                    ],
                  ],
                );
              }
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: _ink,
                      borderRadius: BorderRadius.circular(18),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          "Restaurants · ${rows.length}",
                          style: const TextStyle(
                            fontSize: 23,
                            fontWeight: FontWeight.w800,
                            color: Colors.white,
                          ),
                        ),
                        Text(
                          "$linked ${t('POS linked', 'avec caisse')}   ·   $open ${t('unclaimed', 'non revendiqués')}   ·   $pending ${t('with claims', 'avec demandes')}",
                          style: const TextStyle(color: Color(0xffd9f6ec)),
                        ),
                        Text(
                          "${data?['updated'] ?? '—'} Paris",
                          style: const TextStyle(
                            color: Color(0xffb7e0d9),
                            fontSize: 12,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (loading || busy) const LinearProgressIndicator(),
                  if (failed)
                    TextButton(
                      onPressed: load,
                      child: Text(
                        t(
                          'Could not load. Retry',
                          'Chargement impossible. Réessayer',
                        ),
                      ),
                    ),
                  if (widget.admin) ...[
                    if (_list(data?['templates']).isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Wrap(
                          spacing: 12,
                          runSpacing: 6,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            FilledButton.icon(
                              onPressed:
                                  busy || !rows.any((r) => !created(r, true))
                                  ? null
                                  : () => setup(),
                              icon: const Icon(Icons.add),
                              label: Text(t('Create POS', 'Créer une caisse')),
                            ),
                            FilledButton.icon(
                              onPressed:
                                  busy || !rows.any((r) => !created(r, false))
                                  ? null
                                  : () => setup(null, true),
                              icon: const Icon(Icons.language),
                              label: Text(t('Create website', 'Créer un site')),
                            ),
                            OutlinedButton(
                              onPressed: demos,
                              child: Text(
                                t('Template demos', 'Démos des modèles'),
                              ),
                            ),
                          ],
                        ),
                      ),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 14,
                      runSpacing: 6,
                      children: [
                        SizedBox(
                          width: 350,
                          child: TextField(
                            controller: search,
                            onChanged: (_) => setState(() {}),
                            decoration: InputDecoration(
                              prefixIcon: const Icon(Icons.search),
                              hintText: t(
                                'Restaurant, city, owner',
                                'Restaurant, ville, propriétaire',
                              ),
                              border: const OutlineInputBorder(),
                            ),
                          ),
                        ),
                        SizedBox(
                          width: 235,
                          child: DropdownButton<String>(
                            isExpanded: true,
                            value: channel,
                            items: [
                              for (final e in options.entries)
                                DropdownMenuItem(
                                  value: e.key,
                                  child: Text(
                                    e.value,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                            ],
                            onChanged: (v) => setState(() => channel = v!),
                          ),
                        ),
                        TextButton(
                          onPressed: () => setState(() {
                            ownership = channel = 'all';
                            search.clear();
                          }),
                          child: Text(t('Clear filters', 'Réinitialiser')),
                        ),
                      ],
                    ),
                    Wrap(
                      spacing: 7,
                      children: [
                        for (final e in {
                          'all': t('All', 'Tous'),
                          'open': t('Unclaimed', 'Non revendiqués'),
                          'pending': t('Pending claims', 'Demandes en attente'),
                          'owned': t('Assigned', 'Attribués'),
                        }.entries)
                          ChoiceChip(
                            showCheckmark: false,
                            selected: ownership == e.key,
                            label: Text(e.value),
                            onSelected: (_) =>
                                setState(() => ownership = e.key),
                          ),
                      ],
                    ),
                  ],
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    child: Text(
                      "${filtered.length} / ${rows.length} · ${t('Tap a product count for details', 'Touchez un compteur pour voir les produits')}",
                    ),
                  ),
                  if (filtered.isEmpty && !loading && !failed)
                    Text(
                      t(
                        'No matching restaurants.',
                        'Aucun restaurant correspondant.',
                      ),
                    ),
                ],
              );
            },
          );
        },
      ),
    );
  }
}
