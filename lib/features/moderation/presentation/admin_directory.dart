import 'dart:async';
import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

typedef _Row = Map<String, dynamic>;

class AdminDirectory extends StatefulWidget {
  const AdminDirectory({
    super.key,
    required this.view,
    required this.revision,
    this.fetch,
  });
  final String view;
  final int revision;
  final Future<Map<String, dynamic>> Function(String)? fetch;
  @override
  State<AdminDirectory> createState() => _AdminDirectoryState();
}

class _AdminDirectoryState extends State<AdminDirectory> {
  static const ink = Color(0xff103c39);
  final search = TextEditingController();
  late String view = widget.view;
  late final Timer timer;
  int sequence = 0;
  bool loading = false, error = false;
  String filter = 'all', sort = 'registered', category = 'all';
  _Row? data;
  bool get business => widget.view != 'registrations';
  bool get restaurants => widget.view == 'restaurants';
  String t(String en, String fr) =>
      Localizations.localeOf(context).languageCode == 'fr' ? fr : en;

  Map<String, String> get cohorts => {
    'registrations': t('Real users', 'Utilisateurs réels'),
    'pending': t('Unconfirmed', 'Non confirmés'),
    'seed': t('Seed accounts', 'Comptes préchargés'),
    'listing': t('Unclaimed listings', 'Fiches non revendiquées'),
    'bots': t('Official bots', 'Robots officiels'),
    'contributors': t('Contributors', 'Contributeurs'),
    'staff': t('Administrators', 'Administrateurs'),
    'test': t('Test accounts', 'Comptes de test'),
    'system': t('System / anonymous', 'Système / anonymes'),
  };
  Map<String, String> get stages => {
    'ready': t('Setup complete', 'Configuration terminée'),
    'missing': t('No profile', 'Sans profil'),
    'incomplete': t('Incomplete profile', 'Profil incomplet'),
    'preferences': t('Feed setup pending', 'Fil à configurer'),
  };
  Map<String, String> get actions => {
    'posts': t('Posts', 'Publications'),
    'comments': t('Comments', 'Commentaires'),
    'likes': t('Post likes', 'Mentions J’aime'),
    'comment_likes': t('Comment likes', 'Commentaires aimés'),
    'saves': t('Saved posts', 'Publications enregistrées'),
    'follows': t('Follows', 'Abonnements'),
    'favorites': t('Favorite businesses', 'Commerces favoris'),
    'messages': t('Messages sent', 'Messages envoyés'),
    'offers': t('Offer messages', 'Messages d’offres'),
    'claims': t('Business claims', 'Revendications'),
    'feedback': t('Feedback', 'Avis'),
    'post_reports': t('Posts reported', 'Publications signalées'),
    'user_reports': t('Users reported', 'Utilisateurs signalés'),
  };
  @override
  void initState() {
    super.initState();
    load();
    timer = Timer.periodic(const Duration(minutes: 1), (_) {
      if (!loading &&
          WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) {
        load();
      }
    });
  }

  @override
  void didUpdateWidget(AdminDirectory oldWidget) {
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
    final id = ++sequence;
    setState(() {
      loading = true;
      error = false;
    });
    try {
      final result = widget.fetch != null
          ? await widget.fetch!(view)
          : await Supabase.instance.client.rpc(
              'admin_registration_directory',
              params: {'p_view': view},
            );
      if (mounted && id == sequence) {
        setState(() {
          data = _Row.from(result);
          loading = false;
        });
      }
    } catch (_) {
      if (mounted && id == sequence) {
        setState(() {
          error = true;
          loading = false;
          data = null;
        });
      }
    }
  }

  String pretty(dynamic value) {
    final s = (value ?? '').toString().replaceAll('_', ' ').trim();
    return s.isEmpty ? '—' : s[0].toUpperCase() + s.substring(1);
  }

  bool matches(_Row r) {
    final q = search.text.trim().toLowerCase();
    if (q.isNotEmpty &&
        ![
          r['name'],
          r['email'],
          r['city'],
          pretty(r['category']),
          pretty(r['specialty']),
          r['provider'],
        ].whereType<String>().join(' ').toLowerCase().contains(q)) {
      return false;
    }
    if (category != 'all' && r['category'] != category) return false;
    return switch (filter) {
      'active' => r['total'] > 0,
      'quiet' => r['total'] == 0,
      'signed' => r['login'] != null,
      'never' => r['login'] == null,
      'unclaimed' => r['unclaimed'] == true,
      'claimed' => r['claimed'] != null,
      'seed' => r['cohort'] == 'seed',
      'nonseed' => r['cohort'] != 'seed',
      'store' => r['store'] == true,
      'all' => true,
      _ => r['onboarding'] == filter,
    };
  }

  Widget dropdown(
    String value,
    Map<String, String> choices,
    ValueChanged<String> change, {
    double width = 200,
  }) => SizedBox(
    width: width,
    child: DropdownButtonHideUnderline(
      child: DropdownButton<String>(
        isExpanded: true,
        value: value,
        borderRadius: BorderRadius.circular(14),
        items: [
          for (final e in choices.entries)
            DropdownMenuItem(
              value: e.key,
              child: Text(
                e.value,
                overflow: TextOverflow.ellipsis,
                maxLines: 1,
                style: const TextStyle(
                  color: ink,
                  fontWeight: FontWeight.w600,
                  fontSize: 14,
                ),
              ),
            ),
        ],
        onChanged: (v) {
          if (v != null) {
            change(v);
          }
        },
      ),
    ),
  );
  Widget note(String s) =>
      Text(s, style: const TextStyle(color: Color(0xff536c68), fontSize: 13));
  Widget field(String label, String value) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      note(label),
      Text(
        value,
        style: const TextStyle(
          color: ink,
          fontWeight: FontWeight.w600,
          fontSize: 14,
        ),
      ),
    ],
  );
  Widget tag(String label, {bool warning = false}) => Container(
    decoration: BoxDecoration(
      color: warning ? const Color(0xfffff0ce) : const Color(0xffe6f4f1),
      borderRadius: BorderRadius.circular(8),
    ),
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    child: Text(
      label,
      style: TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w600,
        color: warning ? const Color(0xff754909) : ink,
      ),
    ),
  );
  Widget record(_Row r, bool wide) {
    final events = (r['actions'] as List).cast<_Row>();
    final title =
        r['name'] ?? r['email'] ?? t('Unnamed account', 'Compte sans nom');
    final email = r['email'];
    final login = r['login'] ?? t('Never', 'Jamais');
    final latest = events.isEmpty
        ? t('No tracked actions', 'Aucune action enregistrée')
        : "${r['total']} · ${actions[events.first['kind']] ?? events.first['kind']}";
    final identity = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: const TextStyle(
            fontWeight: FontWeight.w700,
            fontSize: 16,
            color: ink,
          ),
        ),
        if (email != null && email != title) note(email),
        if (business)
          note(
            [
              r['city'],
              pretty(r['category']),
              if (r['specialty'] != null) pretty(r['specialty']),
            ].whereType<String>().join(' · '),
          ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 6,
          runSpacing: 4,
          children: [
            if (!business)
              tag(
                stages[r['onboarding']] ?? '—',
                warning: r['onboarding'] != 'ready',
              ),
            if (business) tag(cohorts[r['cohort']] ?? '—'),
            if (business && r['unclaimed'] == true)
              tag(t('Unclaimed', 'Non revendiqué'), warning: true),
            if (r['claimed'] != null) tag(t('Claimed', 'Revendiqué')),
            if (r['store'] == true)
              tag(
                r['test_mode'] == true
                    ? t('Test POS', 'Caisse test')
                    : t('POS linked', 'Caisse liée'),
              ),
            if (r['disabled'] == true)
              tag(t('Disabled', 'Désactivé'), warning: true),
          ],
        ),
      ],
    );
    final joined = field(
      business
          ? t('Listing created', 'Fiche créée')
          : t('Registered', 'Inscription'),
      (business ? r['profile_created'] : r['registered']) ?? '—',
    );
    final last = field(t('Last login', 'Dernière connexion'), login);
    final action = field(
      t('Actions · latest type', 'Actions · dernier type'),
      latest,
    );
    return Card(
      color: Colors.white,
      margin: const EdgeInsets.only(bottom: 8),
      clipBehavior: Clip.antiAlias,
      child: ExpansionTile(
        key: PageStorageKey('$view-${r['id']}'),
        tilePadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        shape: const Border(),
        collapsedShape: const Border(),
        title: wide
            ? Row(
                children: [
                  Expanded(flex: 4, child: identity),
                  Expanded(flex: 2, child: joined),
                  Expanded(flex: 2, child: last),
                  Expanded(flex: 3, child: action),
                ],
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  identity,
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 20,
                    runSpacing: 8,
                    children: [joined, last, action],
                  ),
                ],
              ),
        expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 18),
        children: [
          const Divider(),
          Wrap(
            spacing: 26,
            runSpacing: 12,
            children: [
              if (!business)
                field(
                  t('Sign-in method', 'Méthode de connexion'),
                  pretty(r['provider']),
                ),
              field(
                t('Last seen in app', 'Dernière présence'),
                r['seen'] ?? '—',
              ),
              if (r['device'] != null)
                field(
                  t('Push device updated', 'Appareil mis à jour'),
                  "${r['device']} · ${r['device_seen'] ?? '—'}",
                ),
              if (r['store'] == true)
                field(
                  t('Available menu items', 'Articles disponibles'),
                  "${r['items']}",
                ),
              if (r['store'] == true)
                field(
                  t('Accepting orders', 'Commandes ouvertes'),
                  r['accepting'] == true ? t('Yes', 'Oui') : t('No', 'Non'),
                ),
              if (r['claimed'] != null)
                field(t('Claimed on', 'Revendiqué le'), r['claimed']),
            ],
          ),
          const SizedBox(height: 14),
          Text(
            t('Recorded activity', 'Activité enregistrée'),
            style: const TextStyle(fontWeight: FontWeight.w700, color: ink),
          ),
          if (events.isEmpty)
            note(
              t(
                'No saved actions found. Page views are not tracked here.',
                'Aucune action enregistrée. Les pages consultées ne sont pas suivies ici.',
              ),
            ),
          for (final e in events)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Wrap(
                spacing: 14,
                children: [
                  Text("${actions[e['kind']] ?? e['kind']} × ${e['count']}"),
                  note("${t('Latest', 'Dernière')} · ${e['date']}"),
                ],
              ),
            ),
          if (events.isNotEmpty)
            note(
              t(
                'Totals reflect retained records. Message contents are private.',
                'Totaux des données conservées. Les messages restent privés.',
              ),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final rows = (data?['rows'] as List? ?? []).cast<_Row>();
    final visible = rows.where(matches).toList()
      ..sort((a, b) {
        final first = a[sort], second = b[sort];
        if (first == null && second == null) return 0;
        if (first == null) return 1;
        if (second == null) return -1;
        return sort == 'name'
            ? first.toString().compareTo(second.toString())
            : second.compareTo(first) as int;
      });
    final counts = data?['counts'] as Map? ?? {};
    final categories =
        rows.map((r) => r['category']).whereType<String>().toSet().toList()
          ..sort();
    final summary = <String, int>{
      if (!business)
        t('Real users', 'Utilisateurs réels'): counts['registrations'] ?? 0,
      if (!business)
        t('Total accounts', 'Total des comptes'): counts.values
            .whereType<int>()
            .fold<int>(0, (n, v) => n + v),
      if (view != 'registrations')
        business
                ? t('Listings', 'Fiches')
                : t('Selected group', 'Groupe affiché'):
            rows.length,
      if (!business)
        t('Ever logged in', 'Déjà connectés'): rows
            .where((r) => r['login'] != null)
            .length,
      if (!business)
        t('No profile', 'Sans profil'): rows
            .where((r) => !r['has_profile'])
            .length,
      if (business)
        t('Seeded', 'Préchargées'): rows
            .where((r) => r['cohort'] == 'seed')
            .length,
      if (business)
        t('Unclaimed', 'Non revendiquées'): rows
            .where((r) => r['unclaimed'] == true)
            .length,
      t('With actions', 'Avec actions'): rows
          .where((r) => r['total'] > 0)
          .length,
    };
    return RefreshIndicator(
      onRefresh: load,
      child: LayoutBuilder(
        builder: (context, c) {
          final wide = c.maxWidth >= 940;
          final pad =
              14.0 + ((c.maxWidth - 1230).clamp(0, double.infinity)) / 2;
          return ListView.builder(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: EdgeInsets.symmetric(horizontal: pad, vertical: 14),
            itemCount: visible.length + 1,
            itemBuilder: (context, index) {
              if (index > 0) return record(visible[index - 1], wide);
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: ink,
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          business
                              ? (restaurants
                                    ? 'Restaurants'
                                    : t('Professionals', 'Professionnels'))
                              : cohorts[view]!,
                          style: const TextStyle(
                            fontSize: 23,
                            color: Colors.white,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        if (data != null) ...[
                          Text(
                            "${data!['updated']} Paris · ${t('Updates every minute', 'Mise à jour chaque minute')}",
                            style: const TextStyle(
                              fontSize: 13,
                              color: Color(0xffb7e0d9),
                            ),
                          ),
                          const SizedBox(height: 14),
                          Wrap(
                            runSpacing: 10,
                            spacing: 16,
                            children: [
                              for (final e in summary.entries)
                                SizedBox(
                                  width: wide ? 180 : 116,
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        '${e.value}',
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w800,
                                          fontSize: 25,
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
                  if (loading) const LinearProgressIndicator(),
                  if (error)
                    TextButton.icon(
                      onPressed: load,
                      icon: const Icon(Icons.refresh),
                      label: Text(
                        t(
                          'Could not load. Retry',
                          'Échec du chargement. Réessayer',
                        ),
                      ),
                    ),
                  if (data != null) ...[
                    const SizedBox(height: 12),
                    if (view == 'registrations')
                      note(
                        t(
                          'Confirmed or signed-in accounts, excluding known seeds, bots, test accounts, contributors, staff and unclaimed listings. Identity is not verified.',
                          'Comptes confirmés ou connectés, hors comptes préchargés, robots, tests, contributeurs, équipe et fiches non revendiquées. Identité non vérifiée.',
                        ),
                      ),
                    if (business)
                      note(
                        t(
                          'Directory listings include seeded and staff profiles. Select a row for details.',
                          'Annuaire incluant les fiches préchargées et internes. Sélectionnez une fiche pour les détails.',
                        ),
                      ),
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 12,
                      runSpacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        if (!business)
                          dropdown(
                            view,
                            {
                              for (final e in cohorts.entries)
                                e.key: '${e.value} (${counts[e.key] ?? 0})',
                            },
                            (v) {
                              view = v;
                              filter = 'all';
                              sort = 'registered';
                              search.clear();
                              data = null;
                              load();
                            },
                            width: 245,
                          ),
                        SizedBox(
                          width: 260,
                          child: TextField(
                            controller: search,
                            onChanged: (_) => setState(() {}),
                            decoration: InputDecoration(
                              prefixIcon: const Icon(Icons.search),
                              isDense: true,
                              filled: true,
                              fillColor: Colors.white,
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(14),
                              ),
                              hintText: business
                                  ? t(
                                      'Name, city, specialty',
                                      'Nom, ville, spécialité',
                                    )
                                  : t('Name or email', 'Nom ou e-mail'),
                              suffixIcon: search.text.isEmpty
                                  ? null
                                  : IconButton(
                                      icon: const Icon(Icons.clear),
                                      onPressed: () => setState(search.clear),
                                    ),
                            ),
                          ),
                        ),
                        dropdown(filter, {
                          'all': t('All statuses', 'Tous les statuts'),
                          if (!business) ...stages,
                          if (business) ...{
                            'seed': t('Seeded', 'Préchargées'),
                            'nonseed': t('Not seeded', 'Non préchargées'),
                            'unclaimed': t('Unclaimed', 'Non revendiquées'),
                            'claimed': t('Claimed', 'Revendiquées'),
                            if (restaurants)
                              'store': t('Linked POS', 'Caisse liée'),
                          },
                          'active': t('Has activity', 'Avec activité'),
                          'quiet': t('No activity', 'Sans activité'),
                          'signed': t('Has signed in', 'Déjà connecté'),
                          'never': t('Never signed in', 'Jamais connecté'),
                        }, (v) => setState(() => filter = v)),
                        if (business)
                          dropdown(category, {
                            'all': t('All categories', 'Toutes les catégories'),
                            for (final k in categories) k: pretty(k),
                            if (category != 'all') category: pretty(category),
                          }, (v) => setState(() => category = v)),
                        dropdown(sort, {
                          'registered': t('Newest accounts', 'Comptes récents'),
                          'login': t('Latest login', 'Connexion récente'),
                          'last_action': t('Latest action', 'Action récente'),
                          'total': t('Most actions', 'Plus d’actions'),
                          'name': t('Name A–Z', 'Nom A–Z'),
                        }, (v) => setState(() => sort = v)),
                      ],
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: note(
                        "${visible.length} / ${rows.length} · ${t('Expand a row for activity · Paris time', 'Ouvrez une ligne pour voir l’activité · Heure de Paris')}",
                      ),
                    ),
                    if (visible.isEmpty)
                      Text(t('No matching records', 'Aucun résultat')),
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
