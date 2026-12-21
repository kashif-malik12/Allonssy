import 'dart:async';
import '../../../core/service_categories.dart';
import '../../../core/food_categories.dart';
import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../../../core/item_condition.dart';
import '../../../core/localization/app_localizations.dart';
import '../../../core/market_categories.dart';

typedef MarketData = Map<String, dynamic>;

class MarketplaceConsole extends StatefulWidget {
  const MarketplaceConsole({
    super.key,
    required this.revision,
    required this.section,
    this.fetch,
    this.mutate,
  });
  final int revision;
  final String section;
  final Future<MarketData> Function()? fetch;
  final Future<void> Function(MarketData)? mutate;
  @override
  State<MarketplaceConsole> createState() => _MarketplaceConsoleState();
}

class _MarketplaceConsoleState extends State<MarketplaceConsole> {
  static const ink = Color(0xff103c39), teal = Color(0xff08786d);
  final query = TextEditingController(),
      minimum = TextEditingController(),
      maximum = TextEditingController();
  final scroll = ScrollController();
  final filters = <String, String>{};
  String order = 'newest';
  int sequence = 0;
  bool loading = false, error = false, busy = false;
  late final Timer timer;
  MarketData? data;
  bool get fr => Localizations.localeOf(context).languageCode == 'fr';
  String t(String en, String french) => fr ? french : en;
  bool get gig => widget.section == 'gig';
  bool get food => widget.section == 'food';
  String get heading => gig
      ? t('Gigs', 'Services')
      : food
      ? t('Food ads', 'Annonces alimentaires')
      : t('Marketplace', 'Marché');
  Map<String, String> get sources => {
    'pos': t('Synced from POS', 'Synchronisée depuis la caisse'),
    'native': t('On site', 'Sur le site'),
  };
  String category(String code) => gig
      ? serviceCategoryLabel(code, isFrench: fr)
      : food
      ? foodCategoryLabel(code, isFrench: fr)
      : marketCategoryLabel(code, isFrench: fr);
  String condition(String code) => itemConditionLabel(
    code,
    AppLocalizations(Localizations.localeOf(context)),
  );
  Map<String, String> get statuses => {
    'available': t('Available', 'Disponible'),
    'reserved': t('Reserved', 'Réservé'),
    'sold': gig ? t('Completed', 'Terminé') : t('Sold', 'Vendu'),
  };
  Map<String, String> get intents => gig
      ? {
          'service_offer': t('Service offer', 'Offre de service'),
          'service_request': t('Service request', 'Demande de service'),
        }
      : {
          'selling': t('For sale', 'À vendre'),
          'buying': t('Wanted', 'Recherche'),
        };
  String normalize(String s) {
    s = s.toLowerCase();
    for (final chars in ['eéèêë', 'aàâä', 'iîï', 'oôö', 'uûüù', 'cç']) {
      s = s.replaceAll(RegExp('[$chars]'), chars[0]);
    }
    return s.replaceAll(RegExp('[^a-z0-9]'), '');
  }

  String author(MarketData r) =>
      r['author'] ?? t('Unknown account', 'Compte inconnu');
  String money(num n) {
    final amount = n.toStringAsFixed(n == n.round() ? 0 : 2);
    return "${fr ? amount.replaceAll('.', ',') : amount} €";
  }

  String price(MarketData r) {
    final num? low = r['price'], high = r['max_price'];
    if (gig && low == null && high == null) {
      return r['intent'] == 'service_request'
          ? t('Open budget', 'Budget libre')
          : t('Rate on request', 'Tarif sur demande');
    }
    if (low == null) {
      return high == null
          ? t('Price not set', 'Prix non précisé')
          : t('Up to ${money(high)}', 'Jusqu’à ${money(high)}');
    }
    if (high != null && high > low) return '${money(low)} – ${money(high)}';
    return low == 0 ? t('Free', 'Gratuit') : money(low);
  }

  num? number(TextEditingController c) =>
      num.tryParse(c.text.trim().replaceAll(',', '.'));
  bool get invalid {
    for (final c in [minimum, maximum]) {
      final v = number(c);
      if (c.text.trim().isNotEmpty && (v == null || !v.isFinite || v < 0)) {
        return true;
      }
    }
    return (number(minimum) ?? 0) > (number(maximum) ?? double.infinity);
  }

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
  void didUpdateWidget(MarketplaceConsole oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.revision != widget.revision) load();
  }

  @override
  void dispose() {
    timer.cancel();
    query.dispose();
    minimum.dispose();
    maximum.dispose();
    scroll.dispose();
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
          ? await widget.fetch!()
          : await Supabase.instance.client.rpc(
              'admin_marketplace_console',
              params: {'p_section': widget.section},
            );
      if (mounted && id == sequence) {
        setState(() {
          data = MarketData.from(result);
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

  Future<void> toggle(MarketData row, bool enable) async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        scrollable: true,
        title: Text(row['name']),
        content: Text(
          enable
              ? t(
                  'Restore this listing? Audience, availability and business settings still apply.',
                  'Rétablir cette annonce ? Les règles de visibilité et de disponibilité restent applicables.',
                )
              : t(
                  'Hide this listing from listings, search and feed? Its details and existing conversations will be kept.',
                  'Masquer cette annonce des listes, des recherches et du fil ? Ses détails et les conversations existantes seront conservés.',
                ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(t('Cancel', 'Annuler')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(
              enable
                  ? t('Restore listing', 'Rétablir l’annonce')
                  : t('Hide listing', 'Masquer l’annonce'),
            ),
          ),
        ],
      ),
    );
    if (confirm != true || !mounted || busy) return;
    setState(() => busy = true);
    final params = {
      'p_post': row['id'],
      'p_enabled': enable,
      'p_revision': row['revision'],
    };
    String message;
    try {
      if (widget.mutate != null) {
        await widget.mutate!(params);
      } else {
        await Supabase.instance.client.rpc(
          'admin_marketplace_visibility',
          params: params,
        );
      }
      message = enable
          ? t('Listing restored', 'Annonce rétablie')
          : t('Listing hidden', 'Annonce masquée');
    } catch (_) {
      message = t(
        'Could not save. Review the refreshed listing.',
        'Échec de la modification. Vérifiez l’annonce actualisée.',
      );
    }
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
    setState(() => busy = false);
    await load();
  }

  bool matches(MarketData r) {
    for (final e in filters.entries) {
      if (e.key == 'visibility') {
        if (r['enabled'] != (e.value == 'on')) return false;
      } else if (r[e.key] != e.value) {
        return false;
      }
    }
    final min = number(minimum), max = number(maximum);
    if (min != null || max != null) {
      final num? cost = r['price'] ?? r['max_price'];
      if (cost == null ||
          (min != null && (r['max_price'] ?? cost) < min) ||
          (max != null && cost > max)) {
        return false;
      }
    }
    final text = normalize(query.text);
    return text.isEmpty ||
        normalize(
          [
            r['name'],
            author(r),
            r['author_name'],
            r['description'],
            r['location'],
            category(r['category'] ?? ''),
            r['author_id'],
          ].whereType<String>().join(' '),
        ).contains(text);
  }

  void change(VoidCallback apply) {
    setState(apply);
    if (scroll.hasClients) scroll.jumpTo(0);
  }

  void clear() => change(() {
    query.clear();
    minimum.clear();
    maximum.clear();
    filters.clear();
    order = 'newest';
  });
  Widget select(String key, String all, Map<String, String> choices) {
    final value = filters[key] ?? '';
    return SizedBox(
      width: 198,
      child: DropdownButton<String>(
        value: value,
        isExpanded: true,
        borderRadius: BorderRadius.circular(14),
        items: [
          for (final e in {
            '': all,
            ...choices,
            if (value != '' && !choices.containsKey(value)) value: value,
          }.entries)
            DropdownMenuItem(
              value: e.key,
              child: Text(
                e.value,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: value == '' ? ink : teal,
                  fontWeight: FontWeight.w600,
                  fontSize: 14,
                ),
              ),
            ),
        ],
        onChanged: (v) => change(() {
          if (v == null || v == '') {
            filters.remove(key);
          } else {
            filters[key] = v;
          }
        }),
      ),
    );
  }

  Widget field(TextEditingController c, String label, double width) => SizedBox(
    width: width,
    child: TextField(
      controller: c,
      onChanged: (_) => change(() {}),
      keyboardType: c == query
          ? TextInputType.text
          : const TextInputType.numberWithOptions(decimal: true),
      decoration: InputDecoration(
        isDense: true,
        filled: true,
        fillColor: Colors.white,
        labelText: label,
        prefixIcon: c == query ? const Icon(Icons.search) : null,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
  );
  Widget controls(List<MarketData> rows) {
    List<String> options(String k) =>
        rows
            .map((r) => r[k])
            .whereType<String>()
            .where((s) => s.isNotEmpty)
            .toSet()
            .toList()
          ..sort();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 18),
        Wrap(
          spacing: 12,
          runSpacing: 10,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            field(
              query,
              gig
                  ? t('Service, poster or location', 'Service, auteur ou lieu')
                  : food
                  ? t(
                      'Dish, restaurant or location',
                      'Plat, restaurant ou lieu',
                    )
                  : t('Product, poster or location', 'Produit, auteur ou lieu'),
              355,
            ),
            field(minimum, t('Min €', 'Min €'), 116),
            field(maximum, t('Max €', 'Max €'), 116),
            TextButton(
              onPressed: clear,
              child: Text(t('Clear filters', 'Réinitialiser')),
            ),
          ],
        ),
        if (invalid)
          Text(
            t('Enter a valid price range.', 'Vérifiez la fourchette de prix.'),
            style: const TextStyle(color: Colors.red),
          ),
        Wrap(
          spacing: 14,
          children: [
            select('category', t('All categories', 'Toutes les catégories'), {
              for (final k in options('category')) k: category(k),
            }),
            select('location', t('All locations', 'Tous les lieux'), {
              for (final k in options('location')) k: k,
            }),
            if (!gig && !food)
              select('condition', t('All conditions', 'Tous les états'), {
                for (final k in options('condition')) k: condition(k),
              }),
            if (food)
              select('source', t('All sources', 'Toutes les sources'), sources),
            if (!food)
              select(
                'intent',
                gig
                    ? t('Offers or requests', 'Offres ou demandes')
                    : t('Selling or buying', 'Vente ou recherche'),
                intents,
              ),
            select('visibility', t('All visibility', 'Toutes les annonces'), {
              'on': t('Enabled', 'Activées'),
              'off': t('Hidden', 'Masquées'),
            }),
            select('author_id', t('All posters', 'Tous les auteurs'), {
              for (final r in rows)
                if (r['author_id'] != null)
                  (r['author_id'] as String): author(r),
            }),
            SizedBox(
              width: 198,
              child: DropdownButton<String>(
                isExpanded: true,
                value: order,
                items: [
                  for (final e in {
                    'newest': t('Newest first', 'Plus récentes'),
                    'oldest': t('Oldest first', 'Plus anciennes'),
                    'low': t('Lowest price', 'Prix croissant'),
                    'high': t('Highest price', 'Prix décroissant'),
                  }.entries)
                    DropdownMenuItem(
                      value: e.key,
                      child: Text(
                        e.value,
                        style: const TextStyle(
                          color: ink,
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                ],
                onChanged: (v) => change(() => order = v!),
              ),
            ),
          ],
        ),
        Wrap(
          spacing: 8,
          children: [
            for (final e in {
              '': t('All statuses', 'Tous les statuts'),
              ...statuses,
              if (rows.any((r) => r['status'] == 'unknown'))
                'unknown': t('Unspecified', 'Non précisé'),
            }.entries)
              ChoiceChip(
                showCheckmark: false,
                selected: (filters['status'] ?? '') == e.key,
                label: Text(e.value),
                onSelected: (_) => change(() {
                  if (e.key == '') {
                    filters.remove('status');
                  } else {
                    filters['status'] = e.key;
                  }
                }),
              ),
          ],
        ),
      ],
    );
  }

  Widget tag(String label, {bool good = false}) => Container(
    decoration: BoxDecoration(
      color: good ? const Color(0xffd9f4e9) : const Color(0xffeff2f5),
      borderRadius: BorderRadius.circular(8),
    ),
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
    child: Text(
      label,
      style: TextStyle(
        color: good ? teal : ink,
        fontWeight: FontWeight.w600,
        fontSize: 12,
      ),
    ),
  );
  Widget photo(String? url, double size) {
    final valid = Uri.tryParse(url ?? '');
    const fallback = ColoredBox(
      color: Color(0xffeef3f6),
      child: Center(child: Icon(Icons.image_outlined, color: teal)),
    );
    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: SizedBox.square(
        dimension: size,
        child: valid?.scheme == 'https' && valid!.host.isNotEmpty
            ? InkWell(
                onTap: () => showDialog<void>(
                  context: context,
                  builder: (ctx) => Dialog(
                    child: Stack(
                      children: [
                        InteractiveViewer(
                          child: Image.network(
                            url,
                            fit: BoxFit.contain,
                            errorBuilder: (_, _, _) => fallback,
                          ),
                        ),
                        Positioned(
                          right: 6,
                          top: 6,
                          child: IconButton.filled(
                            onPressed: () => Navigator.pop(ctx),
                            icon: const Icon(Icons.close),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                child: Image.network(
                  url!,
                  fit: BoxFit.cover,
                  errorBuilder: (_, _, _) => fallback,
                ),
              )
            : fallback,
      ),
    );
  }

  Widget card(MarketData r, bool compact) {
    final enabled = r['enabled'] == true;
    final status =
        statuses[r['status']] ?? t('Status unspecified', 'Statut non précisé');
    final location =
        r['location'] ?? t('Location not given', 'Lieu non précisé');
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
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                photo(r['image'], compact ? 68 : 112),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        r['name'],
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          color: ink,
                          fontSize: 18,
                        ),
                      ),
                      Wrap(
                        spacing: 10,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            price(r),
                            style: const TextStyle(
                              color: teal,
                              fontWeight: FontWeight.w800,
                              fontSize: 20,
                            ),
                          ),
                          if (r['original'] != null &&
                              r['price'] != null &&
                              r['original'] > r['price'])
                            Text(
                              money(r['original']),
                              style: const TextStyle(
                                decoration: TextDecoration.lineThrough,
                                color: Colors.black54,
                              ),
                            ),
                        ],
                      ),
                      Text(
                        "${t('Posted by', 'Publié par')} ${author(r)}",
                        style: const TextStyle(
                          color: ink,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      Text(
                        "$location · ${r['created']}",
                        style: const TextStyle(
                          color: Color(0xff526764),
                          fontSize: 13,
                        ),
                      ),
                    ],
                  ),
                ),
                if (!compact) visibilityControl(r, enabled),
              ],
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                tag(status, good: r['status'] == 'available'),
                if (r['category'] != null) tag(category(r['category'])),
                if (!food && !gig && r['condition'] != null)
                  tag(condition(r['condition'])),
                if (food) tag(sources[r['source']] ?? '—'),
                if (r['blocked'] == true)
                  tag(
                    food
                        ? t(
                            'Hidden by restaurant or availability settings',
                            'Masquée par le restaurant ou indisponible',
                          )
                        : t(
                            'Professional listing off',
                            'Fiche professionnelle masquée',
                          ),
                  ),
                if (!food && intents.containsKey(r['intent']))
                  tag(intents[r['intent']]!),
                tag(
                  r['audience'] == 'followers'
                      ? t('Followers only', 'Abonnés uniquement')
                      : t('Public', 'Public'),
                ),
                if (r['disabled'] == true)
                  tag(t('Account disabled', 'Compte désactivé')),
              ],
            ),
            if (compact)
              Align(
                alignment: Alignment.centerLeft,
                child: visibilityControl(r, enabled),
              ),
            ExpansionTile(
              key: PageStorageKey("details-${r['id']}"),
              tilePadding: EdgeInsets.zero,
              childrenPadding: const EdgeInsets.only(bottom: 14),
              shape: const Border(),
              collapsedShape: const Border(),
              expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
              title: Text(
                t('Listing details', 'Détails de l’annonce'),
                style: const TextStyle(
                  color: ink,
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                ),
              ),
              children: [
                if (r['description'] != null) Text(r['description']),
                if (r['second'] != null)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: photo(r['second'], 90),
                  ),
                if (r['author_name'] != null && r['author_name'] != author(r))
                  Text(r['author_name']),
                if (r['changed'] != null)
                  Text(
                    "${t('Visibility changed', 'Visibilité modifiée')} · ${r['changed']}",
                  ),
                if (r['author_id'] != null)
                  TextButton.icon(
                    icon: const Icon(Icons.person_outline),
                    onPressed: () => change(() {
                      filters.clear();
                      query.clear();
                      minimum.clear();
                      maximum.clear();
                      filters['author_id'] = r['author_id'];
                    }),
                    label: Text(
                      t(
                        'All listings by this poster',
                        'Toutes les annonces de cet auteur',
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget visibilityControl(MarketData r, bool enabled) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Text(
        enabled ? t('Enabled', 'Activée') : t('Hidden', 'Masquée'),
        style: TextStyle(
          color: enabled ? teal : const Color(0xff804200),
          fontWeight: FontWeight.bold,
        ),
      ),
      const SizedBox(width: 6),
      Tooltip(
        message: t('Listing visibility', 'Visibilité de l’annonce'),
        child: Switch(
          value: enabled,
          onChanged: busy ? null : (v) => toggle(r, v),
        ),
      ),
    ],
  );
  @override
  Widget build(BuildContext context) {
    final rows = (data?['rows'] as List? ?? []).cast<MarketData>();
    final results = invalid ? <MarketData>[] : rows.where(matches).toList();
    final visible = order == 'oldest' ? results.reversed.toList() : results;
    if (order == 'high' || order == 'low') {
      visible.sort((a, b) {
        final num? first = a['price'] ?? a['max_price'],
            second = b['price'] ?? b['max_price'];
        if (first == null) return second == null ? 0 : 1;
        if (second == null) return -1;
        return order == 'low'
            ? first.compareTo(second)
            : second.compareTo(first);
      });
    }
    final summary = {
      t('Enabled', 'Activées'): rows.where((r) => r['enabled'] == true).length,
      t('Hidden', 'Masquées'): rows.where((r) => r['enabled'] == false).length,
      for (final e in statuses.entries)
        e.value: rows.where((r) => r['status'] == e.key).length,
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
              if (index > 0) return card(visible[index - 1], c.maxWidth < 660);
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
                        Text(
                          "$heading · ${data == null ? '—' : rows.length}",
                          style: const TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 23,
                            color: Colors.white,
                          ),
                        ),
                        if (data != null) ...[
                          Text(
                            "${data!['updated']} Paris · ${t('Updates every minute', 'Actualisation chaque minute')}",
                            style: const TextStyle(color: Color(0xffc2e9dc)),
                          ),
                          const SizedBox(height: 12),
                          Wrap(
                            spacing: 14,
                            runSpacing: 8,
                            children: [
                              for (final e in summary.entries)
                                SizedBox(
                                  width: c.maxWidth >= 820 ? 135 : 96,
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
                    controls(rows),
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      child: Text(
                        "${visible.length} / ${rows.length} · ${t('Listings', 'Annonces')}",
                      ),
                    ),
                    if (visible.isEmpty && !invalid)
                      Card(
                        color: Colors.white,
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Text(
                            rows.isEmpty
                                ? t(
                                    'No listings yet. New listings will appear here.',
                                    'Aucune annonce pour le moment. Les nouvelles annonces apparaîtront ici.',
                                  )
                                : t(
                                    'No matching listings. Try clearing filters.',
                                    'Aucun résultat. Réinitialisez les filtres.',
                                  ),
                            textAlign: TextAlign.center,
                          ),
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
