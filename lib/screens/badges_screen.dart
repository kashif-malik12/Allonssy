import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../widgets/neighbour_badges_row.dart';

class BadgesScreen extends StatefulWidget {
  const BadgesScreen({super.key, this.userId});

  final String? userId;

  @override
  State<BadgesScreen> createState() => _BadgesScreenState();
}

class _BadgesScreenState extends State<BadgesScreen>
    with SingleTickerProviderStateMixin {
  final _db = Supabase.instance.client;
  late final TabController _tabs;

  bool _loading = true;
  String? _error;
  int _score = 0;
  List<Map<String, dynamic>> _badges = [];
  List<Map<String, dynamic>> _leaderboard = [];
  String _city = 'ALL';

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';
  String _t(String en, String fr) => _fr ? fr : en;

  String? get _targetUserId => widget.userId ?? _db.auth.currentUser?.id;

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 2, vsync: this);
    _load();
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final target = _targetUserId;
      final isSelf = target != null && target == _db.auth.currentUser?.id;
      final Future<dynamic> badgeFuture = target == null
          ? Future<dynamic>.value(<String, dynamic>{'badges': [], 'score': 0})
          : _db.rpc(
              isSelf ? 'refresh_my_badges' : 'get_user_badges',
              params: isSelf ? null : {'p_user_id': target},
            );
      final Future<dynamic> boardFuture = _db.rpc(
        'get_community_leaderboard',
        params: {'p_city': _city == 'ALL' ? null : _city},
      );

      final res = await Future.wait<dynamic>([badgeFuture, boardFuture]);
      if (!mounted) return;
      final badgeMap = Map<String, dynamic>.from(res[0] as Map? ?? {});
      setState(() {
        _score = (badgeMap['score'] as num?)?.toInt() ?? 0;
        _badges = List<Map<String, dynamic>>.from(
          (badgeMap['badges'] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _leaderboard = List<Map<String, dynamic>>.from(
          (res[1] as List? ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_t('Badges & Top Neighbours', 'Badges & Classement')),
        bottom: TabBar(
          controller: _tabs,
          tabs: [
            Tab(icon: const Icon(Icons.military_tech_outlined, size: 18), text: _t('Badges', 'Badges')),
            Tab(icon: const Icon(Icons.leaderboard_outlined, size: 18), text: _t('Leaderboard', 'Classement')),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!))
              : TabBarView(
                  controller: _tabs,
                  children: [_buildBadgesTab(), _buildLeaderboardTab()],
                ),
    );
  }

  Widget _buildBadgesTab() {
    if (_targetUserId == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.military_tech_outlined,
                  size: 52, color: Colors.black38),
              const SizedBox(height: 12),
              Text(
                _t('Sign in to track your neighbourhood badges and points.',
                    'Connectez-vous pour suivre vos badges et points de quartier.'),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () => context.push('/login'),
                child: Text(_t('Sign in', 'Connexion')),
              ),
            ],
          ),
        ),
      );
    }

    final earnedCount = _badges.where((b) => b['earned'] == true).length;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(14),
        children: [
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              gradient: const LinearGradient(
                colors: [Color(0xFF0F766E), Color(0xFF115E59)],
              ),
              borderRadius: BorderRadius.circular(20),
            ),
            child: Row(
              children: [
                const Icon(Icons.workspace_premium,
                    color: Colors.amber, size: 42),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '$_score ${_t('community points', 'points de quartier')}',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 20,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                      Text(
                        '$earnedCount / ${kBadgeCatalog.length} ${_t('badges earned', 'badges débloqués')}',
                        style: const TextStyle(color: Colors.white70),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          ...kBadgeCatalog.map((meta) {
            final row = _badges.firstWhere(
              (b) => b['code'] == meta.code,
              orElse: () => {'earned': false, 'progress': 0, 'target': 1},
            );
            final earned = row['earned'] == true;
            final progress = (row['progress'] as num?)?.toInt() ?? 0;
            final target = ((row['target'] as num?)?.toInt() ?? 1).clamp(1, 999);
            final pct = (progress / target).clamp(0.0, 1.0);

            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
                side: BorderSide(
                  color: earned
                      ? meta.color.withValues(alpha: 0.45)
                      : Colors.transparent,
                ),
              ),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 22,
                      backgroundColor: earned
                          ? meta.color.withValues(alpha: 0.15)
                          : Colors.grey.shade200,
                      foregroundColor: earned ? meta.color : Colors.grey,
                      child: Icon(meta.icon),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Text(
                                meta.title(_fr),
                                style: TextStyle(
                                  fontWeight: FontWeight.w800,
                                  color: earned ? meta.color : Colors.black87,
                                ),
                              ),
                              if (earned) ...[
                                const SizedBox(width: 6),
                                Icon(Icons.check_circle,
                                    size: 16, color: meta.color),
                              ],
                            ],
                          ),
                          const SizedBox(height: 2),
                          Text(
                            meta.desc(_fr),
                            style: const TextStyle(
                                fontSize: 12, color: Colors.black54),
                          ),
                          const SizedBox(height: 6),
                          LinearProgressIndicator(
                            value: pct,
                            minHeight: 6,
                            borderRadius: BorderRadius.circular(99),
                            color: meta.color,
                            backgroundColor: Colors.grey.shade200,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    Text(
                      '$progress/$target',
                      style: const TextStyle(
                          fontSize: 12, fontWeight: FontWeight.w700),
                    ),
                  ],
                ),
              ),
            );
          }),
        ],
      ),
    );
  }

  Widget _buildLeaderboardTab() {
    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
          child: Row(
            children: ['ALL', 'Évry-Courcouronnes', 'Ris-Orangis', 'Grigny']
                .map((c) {
              return Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(c == 'ALL' ? _t('All', 'Tout') : c),
                  selected: _city == c,
                  onSelected: (_) {
                    setState(() => _city = c);
                    _load();
                  },
                ),
              );
            }).toList(),
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: _leaderboard.isEmpty
              ? Center(
                  child: Text(_t('No ranked neighbours yet.',
                      'Aucun voisin classé pour le moment.')),
                )
              : ListView.builder(
                  padding: const EdgeInsets.all(12),
                  itemCount: _leaderboard.length,
                  itemBuilder: (_, i) {
                    final u = _leaderboard[i];
                    final rank = i + 1;
                    final medalColor = rank == 1
                        ? Colors.amber.shade700
                        : rank == 2
                            ? Colors.blueGrey
                            : rank == 3
                                ? Colors.brown
                                : Colors.teal;
                    return Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor: medalColor.withValues(alpha: 0.15),
                          foregroundColor: medalColor,
                          child: Text(
                            '#$rank',
                            style: const TextStyle(fontWeight: FontWeight.w900),
                          ),
                        ),
                        title: Text(
                          (u['display_name'] ?? 'Voisin').toString(),
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        subtitle: Text(
                          '${u['city'] ?? ''} · ${u['badge_count'] ?? 0} badges',
                        ),
                        trailing: Text(
                          '${u['score'] ?? 0} pts',
                          style: const TextStyle(
                            fontWeight: FontWeight.w900,
                            color: Color(0xFF0F766E),
                          ),
                        ),
                        onTap: () => context.push('/p/${u['id']}'),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}
