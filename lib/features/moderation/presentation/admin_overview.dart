import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class AdminOverview extends StatefulWidget {
  const AdminOverview({
    super.key,
    required this.openTab,
    required this.revision,
    this.fetch,
  });
  final ValueChanged<int> openTab;
  final int revision;
  final Future<Map<String, dynamic>> Function(int, String, String)? fetch;
  @override
  State<AdminOverview> createState() => _AdminOverviewState();
}

class _AdminOverviewState extends State<AdminOverview> {
  static const ink = Color(0xff103c39), teal = Color(0xff08786d);
  int days = 1, request = 0;
  String source = 'all', kind = 'all';
  Map<String, dynamic>? data;
  bool busy = false, failed = false;
  late final Timer timer;

  @override
  void initState() {
    super.initState();
    load();
    timer = Timer.periodic(const Duration(minutes: 1), (_) {
      if (!busy &&
          WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) {
        load();
      }
    });
  }

  @override
  void didUpdateWidget(AdminOverview oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.revision != oldWidget.revision) load();
  }

  @override
  void dispose() {
    timer.cancel();
    super.dispose();
  }

  Future<void> load({bool reset = false}) async {
    final id = ++request;
    setState(() {
      busy = true;
      failed = false;
      if (reset) data = null;
    });
    try {
      final result = widget.fetch != null
          ? await widget.fetch!(days, source, kind)
          : await Supabase.instance.client.rpc(
              'admin_activity_overview',
              params: {'p_days': days, 'p_source': source, 'p_kind': kind},
            );
      if (mounted && id == request) {
        setState(() {
          data = Map<String, dynamic>.from(result);
          busy = false;
        });
      }
    } catch (_) {
      if (mounted && id == request) {
        setState(() {
          failed = true;
          busy = false;
        });
      }
    }
  }

  bool get fr => Localizations.localeOf(context).languageCode == 'fr';
  String t(String en, String french) => fr ? french : en;
  Map<String, String> get labels => {
    'all': t('All sources', 'Toutes les sources'),
    'news': t('Live news', 'Actualités auto'),
    'muse': 'Muse',
    'seed_listing': t('Seeded listings', 'Fiches préchargées'),
    'pos': t('Unclaimed POS', 'Caisse non revendiquée'),
    'muse_listing': t('Muse listings', 'Fiches Muse'),
    'unclaimed': t('Other unclaimed', 'Autres fiches libres'),
    'bot': t('Official bots', 'Robots officiels'),
    'seed': t('Local seed accounts', 'Comptes préchargés'),
    'admin': t('Admins', 'Administrateurs'),
    'contributor': t('Other contributors', 'Autres contributeurs'),
    'other': t('Other profiles', 'Autres profils'),
    'external': t('Other imports', 'Autres imports'),
    'unknown': t('Unknown', 'Inconnu'),
  };
  Widget panel(List<Widget> children) => Container(
    padding: const EdgeInsets.all(18),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(20),
      border: Border.all(color: const Color(0xffdce7e4)),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    ),
  );
  Widget title(String text) => Text(
    text,
    style: const TextStyle(
      fontWeight: FontWeight.w800,
      fontSize: 18,
      color: ink,
    ),
  );
  Widget note(String text) => Text(
    text,
    style: const TextStyle(fontSize: 13, color: Color(0xff526764)),
  );
  Widget metric(IconData icon, String name, String key, String sub) => panel([
    Icon(icon, color: teal, size: 22),
    const SizedBox(height: 8),
    Text(
      '${data![key]}',
      style: const TextStyle(
        fontSize: 30,
        fontWeight: FontWeight.w900,
        color: ink,
      ),
    ),
    Text(name, style: const TextStyle(fontWeight: FontWeight.w700)),
    note(sub),
  ]);
  Widget distribution(String heading, String key, int total, String filter) {
    final entries = Map<String, int>.from(data![key] ?? {}).entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));
    return panel([
      title(heading),
      const SizedBox(height: 6),
      note(
        filter == 'profile'
            ? t(
                'All profiles · current status',
                'Tous les profils · état actuel',
              )
            : t(
                'Selected period · by origin',
                'Période sélectionnée · par origine',
              ),
      ),
      if (entries.isEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 16),
          child: note(t('No posts', 'Aucune publication')),
        ),
      for (final e in entries)
        Padding(
          padding: const EdgeInsets.only(top: 14),
          child: Column(
            children: [
              Row(
                children: [
                  Expanded(child: Text(labels[e.key] ?? e.key)),
                  Text(
                    '${e.value}',
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ],
              ),
              const SizedBox(height: 5),
              LinearProgressIndicator(
                value: e.value / math.max(1, total),
                minHeight: 6,
                borderRadius: BorderRadius.circular(6),
                backgroundColor: const Color(0xffedf2f2),
                color: e.key == 'news' ? const Color(0xff3665aa) : teal,
              ),
            ],
          ),
        ),
    ]);
  }

  Widget choice(
    String value,
    Map<String, String> options,
    ValueChanged<String> change,
  ) => SizedBox(
    width: 240,
    child: DropdownButton<String>(
      isExpanded: true,
      value: value,
      borderRadius: BorderRadius.circular(14),
      items: [
        for (final e in options.entries)
          DropdownMenuItem(
            value: e.key,
            child: Text(
              e.value,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
            ),
          ),
      ],
      onChanged: (v) {
        if (v != null) {
          change(v);
          load(reset: true);
        }
      },
    ),
  );
  Widget activity() {
    final rows = data!['recent'] as List? ?? [];
    final trend = data!['trend'] as List? ?? [];
    final peak = trend.fold<int>(1, (n, r) => math.max(n, r['n'] as int));
    return panel([
      title(t('Activity', 'Activité')),
      note(
        t(
          'Filters apply to the timeline and latest 30 matches.',
          'Filtres appliqués à la courbe et aux 30 derniers résultats.',
        ),
      ),
      Wrap(
        spacing: 18,
        children: [
          choice(kind, {
            'all': t('All events', 'Tout'),
            'post': t('Posts', 'Publications'),
            'profile': t('New profiles', 'Nouveaux profils'),
          }, (v) => kind = v),
          choice(source, labels, (v) => source = v),
          if (kind != 'all' || source != 'all')
            TextButton(
              onPressed: () {
                kind = source = 'all';
                load(reset: true);
              },
              child: Text(t('Clear', 'Effacer')),
            ),
        ],
      ),
      title('${data!['matches']} ${t("events", "événements")}'),
      if (days > 1 && trend.isNotEmpty) ...[
        const SizedBox(height: 12),
        SizedBox(
          height: 90,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (final r in trend)
                Expanded(
                  child: Tooltip(
                    message: "${r['day']} · ${r['n']}",
                    child: Container(
                      margin: EdgeInsets.symmetric(
                        horizontal: days > 30 ? 0.4 : 1.5,
                      ),
                      height: math.max(2.0, 88.0 * (r['n'] as int) / peak),
                      decoration: BoxDecoration(
                        color: r['n'] == 0 ? Colors.black12 : teal,
                        borderRadius: BorderRadius.circular(4),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [note(trend.first['day']), note(trend.last['day'])],
        ),
      ],
      if (rows.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 20),
          child: note(
            t(
              'No matching events. Try a longer period or clear filters.',
              'Aucun résultat. Changez de période ou effacez les filtres.',
            ),
          ),
        ),
      for (final row in rows) ...[
        const Divider(height: 26, color: Color(0xffe6edec)),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            CircleAvatar(
              radius: 18,
              backgroundColor: const Color(0xffe4f4f0),
              child: Icon(
                row['kind'] == 'post'
                    ? Icons.article_outlined
                    : Icons.person_add_alt,
                color: teal,
                size: 18,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  note(
                    "${row['time']}  ·  ${labels[row['source']] ?? row['source']}  ·  ${row['kind'] == 'post' ? t('Post', 'Publication') : t('New profile', 'Nouveau profil')}",
                  ),
                  Text(
                    row['label'],
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  if (row['detail'] != '')
                    Text(
                      row['detail'],
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                    ),
                ],
              ),
            ),
          ],
        ),
      ],
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final d = data;
    final period = days == 1
        ? t('Today', "Aujourd’hui")
        : t('Last $days days', '$days derniers jours');
    return RefreshIndicator(
      onRefresh: load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(14),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 1180),
              child: LayoutBuilder(
                builder: (context, c) {
                  final wide = c.maxWidth >= 820;
                  final cols = wide
                      ? 4
                      : c.maxWidth >= 340
                      ? 2
                      : 1;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          color: ink,
                          borderRadius: BorderRadius.circular(22),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              t('Community overview', 'Vue d’ensemble'),
                              style: const TextStyle(
                                color: Colors.white,
                                fontWeight: FontWeight.w800,
                                fontSize: 24,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              "${d?['updated'] ?? '—'} Paris  ·  ${t('Refresh every minute', 'Actualisation chaque minute')}",
                              style: const TextStyle(color: Color(0xffc2e9dc)),
                            ),
                            const SizedBox(height: 12),
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              children: [
                                for (final n in [1, 7, 30, 90])
                                  ChoiceChip(
                                    showCheckmark: false,
                                    selected: days == n,
                                    selectedColor: const Color(0xffffd66b),
                                    label: Text(
                                      n == 1
                                          ? t('Today', 'Aujourd’hui')
                                          : '$n${fr ? " j" : "d"}',
                                    ),
                                    onSelected: (_) {
                                      days = n;
                                      load(reset: true);
                                    },
                                  ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      if (busy) const LinearProgressIndicator(),
                      if (failed)
                        TextButton.icon(
                          onPressed: load,
                          icon: const Icon(Icons.refresh),
                          label: Text(
                            t(
                              'Update failed. Data may be stale. Retry',
                              'Échec de mise à jour. Données potentiellement anciennes. Réessayer',
                            ),
                          ),
                        ),
                      if (d != null) ...[
                        const SizedBox(height: 14),
                        Wrap(
                          spacing: 12,
                          runSpacing: 12,
                          children: [
                            for (final item in [
                              metric(
                                Icons.groups_outlined,
                                t('Profiles', 'Profils'),
                                'profiles',
                                t('All records', 'Toutes les fiches'),
                              ),
                              metric(
                                Icons.person_add_alt,
                                t('New profiles', 'Nouveaux profils'),
                                'new_profiles',
                                period,
                              ),
                              metric(
                                Icons.article_outlined,
                                t('Posts', 'Publications'),
                                'posts',
                                period,
                              ),
                              metric(
                                Icons.sensors,
                                t('Seen recently', 'Présence récente'),
                                'seen',
                                t('Last 5 min', 'Dernières 5 min'),
                              ),
                            ])
                              SizedBox(
                                width: (c.maxWidth - 12 * (cols - 1)) / cols,
                                child: item,
                              ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        panel([
                          title(t('Review queue', 'À examiner')),
                          Wrap(
                            spacing: 12,
                            children: [
                              TextButton.icon(
                                onPressed: () => widget.openTab(6),
                                icon: const Icon(Icons.flag_outlined),
                                label: Text(
                                  "${d['reports']} ${t('pending reports', 'signalements en attente')}",
                                ),
                              ),
                              TextButton.icon(
                                onPressed: () => widget.openTab(6),
                                icon: const Icon(Icons.storefront),
                                label: Text(
                                  "${d['claims']} ${t('pending claims', 'revendications en attente')}",
                                ),
                              ),
                              TextButton.icon(
                                onPressed: () => widget.openTab(1),
                                icon: const Icon(
                                  Icons.manage_accounts_outlined,
                                ),
                                label: Text(
                                  t('Manage profiles', 'Gérer les profils'),
                                ),
                              ),
                            ],
                          ),
                          note(
                            t(
                              "${d['accounts']} auth accounts · ${d['missing']} without a profile · ${d['signups']} created in this period. Includes automated accounts.",
                              "${d['accounts']} comptes · ${d['missing']} sans profil · ${d['signups']} créés sur la période. Comptes automatisés inclus.",
                            ),
                          ),
                          const SizedBox(height: 6),
                          note(
                            t(
                              "${d['all_posts']} posts overall. This period includes ${d['news']} news imports and ${d['muse']} posts logged by Muse.",
                              "${d['all_posts']} publications au total. Sur la période, ${d['news']} actualités importées et ${d['muse']} publications de Muse.",
                            ),
                          ),
                        ]),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 12,
                          runSpacing: 12,
                          children: [
                            for (final item in [
                              distribution(
                                t(
                                  'Profile breakdown',
                                  'Répartition des profils',
                                ),
                                'groups',
                                d['profiles'],
                                'profile',
                              ),
                              distribution(
                                t('Post sources', 'Sources des publications'),
                                'sources',
                                d['posts'],
                                'post',
                              ),
                            ])
                              SizedBox(
                                width: wide
                                    ? (c.maxWidth - 12) / 2
                                    : c.maxWidth,
                                child: item,
                              ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        activity(),
                      ],
                    ],
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }
}
