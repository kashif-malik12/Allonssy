import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class BadgeMeta {
  const BadgeMeta({
    required this.code,
    required this.icon,
    required this.color,
    required this.enTitle,
    required this.frTitle,
    required this.enDesc,
    required this.frDesc,
  });

  final String code;
  final IconData icon;
  final Color color;
  final String enTitle;
  final String frTitle;
  final String enDesc;
  final String frDesc;

  String title(bool fr) => fr ? frTitle : enTitle;
  String desc(bool fr) => fr ? frDesc : enDesc;
}

const List<BadgeMeta> kBadgeCatalog = [
  BadgeMeta(
    code: 'first_post',
    icon: Icons.record_voice_over_outlined,
    color: Color(0xFF0F766E),
    enTitle: 'First Voice',
    frTitle: 'Première voix',
    enDesc: 'Publish your first local post',
    frDesc: 'Publier votre 1re publication locale',
  ),
  BadgeMeta(
    code: 'active_voice',
    icon: Icons.campaign_outlined,
    color: Color(0xFF0369A1),
    enTitle: 'Active Voice',
    frTitle: 'Voix active',
    enDesc: 'Publish 5 local posts',
    frDesc: 'Publier 5 publications locales',
  ),
  BadgeMeta(
    code: 'helpful_neighbour',
    icon: Icons.volunteer_activism_outlined,
    color: Color(0xFFD97706),
    enTitle: 'Helpful Neighbour',
    frTitle: 'Voisin solidaire',
    enDesc: 'Post 3 replies or local alerts',
    frDesc: 'Poster 3 réponses ou alertes',
  ),
  BadgeMeta(
    code: 'event_goer',
    icon: Icons.event_available_outlined,
    color: Color(0xFF7C3AED),
    enTitle: 'Local Regular',
    frTitle: 'Habitué local',
    enDesc: 'RSVP to an event or vote in a poll',
    frDesc: 'Participer à un événement ou sondage',
  ),
  BadgeMeta(
    code: 'trusted_seller',
    icon: Icons.verified_outlined,
    color: Color(0xFF15803D),
    enTitle: 'Trusted Seller',
    frTitle: 'Vendeur fiable',
    enDesc: 'Complete a sale or earn a 4★+ gig review',
    frDesc: 'Vendre un article ou recevoir 4★+',
  ),
  BadgeMeta(
    code: 'local_guide',
    icon: Icons.explore_outlined,
    color: Color(0xFFBE123C),
    enTitle: 'Local Guide',
    frTitle: 'Guide du quartier',
    enDesc: 'Share 2 alerts, events or polls',
    frDesc: 'Créer 2 alertes, événements ou sondages',
  ),
  BadgeMeta(
    code: 'deal_hunter',
    icon: Icons.local_offer_outlined,
    color: Color(0xFFEA580C),
    enTitle: 'Early Bird',
    frTitle: 'Chasseur de bons plans',
    enDesc: 'Reserve a flash deal basket',
    frDesc: 'Réserver un bon plan flash',
  ),
  BadgeMeta(
    code: 'group_builder',
    icon: Icons.groups_outlined,
    color: Color(0xFF4F46E5),
    enTitle: 'Community Builder',
    frTitle: 'Animateur local',
    enDesc: 'Create 1 group or join 2 groups',
    frDesc: 'Créer 1 groupe ou en rejoindre 2',
  ),
];

BadgeMeta badgeMetaFor(String code) {
  return kBadgeCatalog.firstWhere(
    (b) => b.code == code,
    orElse: () => kBadgeCatalog.first,
  );
}

class NeighbourBadgesRow extends StatefulWidget {
  const NeighbourBadgesRow({super.key, required this.userId});

  final String userId;

  @override
  State<NeighbourBadgesRow> createState() => _NeighbourBadgesRowState();
}

class _NeighbourBadgesRowState extends State<NeighbourBadgesRow> {
  List<Map<String, dynamic>> _earned = const [];
  int _score = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant NeighbourBadgesRow oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.userId != widget.userId) _load();
  }

  Future<void> _load() async {
    try {
      final raw = await Supabase.instance.client.rpc(
        'get_user_badges',
        params: {'p_user_id': widget.userId},
      );
      if (!mounted || raw is! Map) return;
      final list = (raw['badges'] as List? ?? [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .where((e) => e['earned'] == true)
          .toList();
      setState(() {
        _earned = list;
        _score = (raw['score'] as num?)?.toInt() ?? 0;
      });
    } catch (_) {
      // Non-critical decoration on profile header.
    }
  }

  @override
  Widget build(BuildContext context) {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    if (_earned.isEmpty && _score == 0) return const SizedBox.shrink();

    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () => context.push('/badges?user=${widget.userId}'),
        child: Wrap(
          spacing: 6,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              decoration: BoxDecoration(
                color: const Color(0xFF0F766E).withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                '$_score pts',
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w800,
                  color: Color(0xFF0F766E),
                ),
              ),
            ),
            for (final item in _earned.take(4))
              Builder(builder: (_) {
                final meta = badgeMetaFor((item['code'] ?? '').toString());
                return Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: meta.color.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(
                      color: meta.color.withValues(alpha: 0.35),
                    ),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(meta.icon, size: 13, color: meta.color),
                      const SizedBox(width: 4),
                      Text(
                        meta.title(fr),
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: meta.color,
                        ),
                      ),
                    ],
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }
}
