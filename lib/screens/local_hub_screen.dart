import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../core/localization/app_localizations.dart';

/// Hyper-local community hub combining:
/// 1) Neighbourhood alerts (RER D/transit, utility/roadworks, mairie, lost pets, urgent help)
/// 2) Local events & brocantes calendar with 1-tap RSVP
class LocalHubScreen extends StatefulWidget {
  const LocalHubScreen({super.key, this.initialTab = 0});

  final int initialTab;

  @override
  State<LocalHubScreen> createState() => _LocalHubScreenState();
}

class _LocalHubScreenState extends State<LocalHubScreen>
    with SingleTickerProviderStateMixin {
  final _db = Supabase.instance.client;
  late final TabController _tabs;

  static const List<String> _cities = [
    'ALL',
    'Évry-Courcouronnes',
    'Ris-Orangis',
    'Grigny',
  ];

  String _selectedCity = 'ALL';
  bool _loading = true;
  String? _error;

  List<Map<String, dynamic>> _alerts = [];
  List<Map<String, dynamic>> _events = [];
  List<Map<String, dynamic>> _polls = [];
  Map<String, String> _myVotes = {};
  Set<String> _myRsvps = {};

  @override
  void initState() {
    super.initState();
    _tabs = TabController(
      length: 3,
      vsync: this,
      initialIndex: widget.initialTab.clamp(0, 2),
    );
    _tabs.addListener(() {
      if (mounted) setState(() {});
    });
    _load();
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  bool get _isSignedIn => _db.auth.currentUser != null;

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      var alertsQuery = _db
          .from('local_alerts')
          .select('id, category, severity, city, title, body, created_at, expires_at')
          .eq('active', true)
          .gt('expires_at', DateTime.now().toUtc().toIso8601String());
      var eventsQuery = _db
          .from('local_events')
          .select('id, category, city, venue, title, description, starts_at, ends_at, is_free, rsvp_count')
          .eq('status', 'published')
          .gte('starts_at', DateTime.now().subtract(const Duration(hours: 6)).toUtc().toIso8601String());
      var pollsQuery = _db
          .from('local_polls')
          .select('id, question, city, topic, expires_at, local_poll_options(id, label, vote_count, sort_order)')
          .gt('expires_at', DateTime.now().toUtc().toIso8601String());

      if (_selectedCity != 'ALL') {
        alertsQuery = alertsQuery.eq('city', _selectedCity);
        eventsQuery = eventsQuery.eq('city', _selectedCity);
        pollsQuery = pollsQuery.eq('city', _selectedCity);
      }

      final alertsFuture = alertsQuery.order('created_at', ascending: false).limit(50);
      final eventsFuture = eventsQuery.order('starts_at', ascending: true).limit(50);
      final pollsFuture = pollsQuery.order('created_at', ascending: false).limit(30);
      final uid = _db.auth.currentUser?.id;
      final rsvpFuture = uid == null
          ? Future.value(<dynamic>[])
          : _db.from('local_event_rsvps').select('event_id').eq('user_id', uid);
      final votesFuture = uid == null
          ? Future.value(<dynamic>[])
          : _db.from('local_poll_votes').select('poll_id, option_id').eq('user_id', uid);

      final results = await Future.wait<dynamic>([
        alertsFuture,
        eventsFuture,
        rsvpFuture,
        pollsFuture,
        votesFuture,
      ]);

      if (!mounted) return;
      setState(() {
        _alerts = List<Map<String, dynamic>>.from(
          (results[0] as List).map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _events = List<Map<String, dynamic>>.from(
          (results[1] as List).map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _myRsvps = {
          for (final r in (results[2] as List))
            if (r is Map && r['event_id'] != null) r['event_id'].toString(),
        };
        _polls = List<Map<String, dynamic>>.from(
          (results[3] as List).map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _myVotes = {
          for (final v in (results[4] as List))
            if (v is Map && v['poll_id'] != null && v['option_id'] != null)
              v['poll_id'].toString(): v['option_id'].toString(),
        };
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

  void _promptSignIn() {
    final l10n = context.l10n;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(l10n.tr('local_hub_sign_in_prompt')),
        action: SnackBarAction(
          label: l10n.tr('sign_in'),
          onPressed: () => context.push('/login'),
        ),
      ),
    );
  }

  Future<void> _toggleRsvp(Map<String, dynamic> event) async {
    if (!_isSignedIn) {
      _promptSignIn();
      return;
    }
    final eventId = event['id'].toString();
    try {
      final res = await _db.rpc(
        'toggle_local_event_rsvp',
        params: {'p_event_id': eventId},
      );
      if (!mounted || res is! Map) return;
      final going = res['going'] == true;
      final count = (res['rsvp_count'] as num?)?.toInt() ?? 0;
      setState(() {
        if (going) {
          _myRsvps.add(eventId);
        } else {
          _myRsvps.remove(eventId);
        }
        final idx = _events.indexWhere((e) => e['id'].toString() == eventId);
        if (idx != -1) {
          _events[idx] = {..._events[idx], 'rsvp_count': count};
        }
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString())),
      );
    }
  }

  Future<void> _openCreateAlertSheet() async {
    if (!_isSignedIn) {
      _promptSignIn();
      return;
    }
    final l10n = context.l10n;
    String category = 'lost_pet';
    String severity = 'warning';
    String city = _selectedCity == 'ALL' ? 'Évry-Courcouronnes' : _selectedCity;
    final titleCtrl = TextEditingController();
    final bodyCtrl = TextEditingController();
    bool saving = false;

    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(
            16,
            8,
            16,
            MediaQuery.of(ctx).viewInsets.bottom + 20,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  l10n.tr('local_hub_post_alert'),
                  style: Theme.of(ctx).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: category,
                  decoration: InputDecoration(labelText: l10n.tr('category')),
                  items: [
                    ('lost_pet', l10n.tr('alert_cat_lost_pet')),
                    ('urgent_help', l10n.tr('alert_cat_urgent_help')),
                    ('rer_d', l10n.tr('alert_cat_rer_d')),
                    ('bus', l10n.tr('alert_cat_bus')),
                    ('roadworks', l10n.tr('alert_cat_roadworks')),
                    ('water', l10n.tr('alert_cat_water')),
                    ('power', l10n.tr('alert_cat_power')),
                  ]
                      .map((e) => DropdownMenuItem(value: e.$1, child: Text(e.$2)))
                      .toList(),
                  onChanged: (v) => setSheet(() => category = v ?? category),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: severity,
                  decoration: InputDecoration(labelText: l10n.tr('local_hub_severity')),
                  items: [
                    ('info', l10n.tr('severity_info')),
                    ('warning', l10n.tr('severity_warning')),
                    ('urgent', l10n.tr('severity_urgent')),
                  ]
                      .map((e) => DropdownMenuItem(value: e.$1, child: Text(e.$2)))
                      .toList(),
                  onChanged: (v) => setSheet(() => severity = v ?? severity),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: city,
                  decoration: InputDecoration(labelText: l10n.tr('city')),
                  items: _cities
                      .where((c) => c != 'ALL')
                      .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                      .toList(),
                  onChanged: (v) => setSheet(() => city = v ?? city),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: titleCtrl,
                  maxLength: 140,
                  decoration: InputDecoration(labelText: l10n.tr('title')),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: bodyCtrl,
                  maxLines: 3,
                  maxLength: 1000,
                  decoration: InputDecoration(labelText: l10n.tr('description')),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: saving
                      ? null
                      : () async {
                          final title = titleCtrl.text.trim();
                          if (title.length < 3) return;
                          setSheet(() => saving = true);
                          try {
                            await _db.from('local_alerts').insert({
                              'category': category,
                              'severity': severity,
                              'city': city,
                              'title': title,
                              'body': bodyCtrl.text.trim(),
                              'created_by': _db.auth.currentUser!.id,
                              'expires_at': DateTime.now()
                                  .toUtc()
                                  .add(Duration(hours: category == 'lost_pet' ? 168 : 48))
                                  .toIso8601String(),
                            });
                            if (ctx.mounted) Navigator.pop(ctx, true);
                          } catch (e) {
                            setSheet(() => saving = false);
                            if (ctx.mounted) {
                              ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString())));
                            }
                          }
                        },
                  child: Text(saving ? '...' : l10n.tr('publish')),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    titleCtrl.dispose();
    bodyCtrl.dispose();
    if (saved == true) _load();
  }

  Future<void> _openCreateEventSheet() async {
    if (!_isSignedIn) {
      _promptSignIn();
      return;
    }
    final l10n = context.l10n;
    String category = 'brocante';
    String city = _selectedCity == 'ALL' ? 'Évry-Courcouronnes' : _selectedCity;
    bool isFree = true;
    DateTime startsAt = DateTime.now().add(const Duration(days: 2));
    final titleCtrl = TextEditingController();
    final venueCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    bool saving = false;

    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(
            16,
            8,
            16,
            MediaQuery.of(ctx).viewInsets.bottom + 20,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  l10n.tr('local_hub_post_event'),
                  style: Theme.of(ctx).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: category,
                  decoration: InputDecoration(labelText: l10n.tr('category')),
                  items: [
                    ('brocante', l10n.tr('event_cat_brocante')),
                    ('market', l10n.tr('event_cat_market')),
                    ('mairie', l10n.tr('event_cat_mairie')),
                    ('sport', l10n.tr('event_cat_sport')),
                    ('family', l10n.tr('event_cat_family')),
                    ('community', l10n.tr('event_cat_community')),
                  ]
                      .map((e) => DropdownMenuItem(value: e.$1, child: Text(e.$2)))
                      .toList(),
                  onChanged: (v) => setSheet(() => category = v ?? category),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: city,
                  decoration: InputDecoration(labelText: l10n.tr('city')),
                  items: _cities
                      .where((c) => c != 'ALL')
                      .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                      .toList(),
                  onChanged: (v) => setSheet(() => city = v ?? city),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: titleCtrl,
                  maxLength: 140,
                  decoration: InputDecoration(labelText: l10n.tr('title')),
                ),
                TextField(
                  controller: venueCtrl,
                  maxLength: 160,
                  decoration: InputDecoration(labelText: l10n.tr('local_hub_venue')),
                ),
                TextField(
                  controller: descCtrl,
                  maxLines: 3,
                  maxLength: 2000,
                  decoration: InputDecoration(labelText: l10n.tr('description')),
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  icon: const Icon(Icons.calendar_today_outlined, size: 18),
                  label: Text(_formatDateTime(startsAt)),
                  onPressed: () async {
                    final d = await showDatePicker(
                      context: ctx,
                      initialDate: startsAt,
                      firstDate: DateTime.now(),
                      lastDate: DateTime.now().add(const Duration(days: 365)),
                    );
                    if (d == null || !ctx.mounted) return;
                    final t = await showTimePicker(
                      context: ctx,
                      initialTime: TimeOfDay.fromDateTime(startsAt),
                    );
                    setSheet(() {
                      startsAt = DateTime(
                        d.year,
                        d.month,
                        d.day,
                        t?.hour ?? 10,
                        t?.minute ?? 0,
                      );
                    });
                  },
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(l10n.tr('local_hub_free_entry')),
                  value: isFree,
                  onChanged: (v) => setSheet(() => isFree = v),
                ),
                const SizedBox(height: 8),
                FilledButton(
                  onPressed: saving
                      ? null
                      : () async {
                          final title = titleCtrl.text.trim();
                          if (title.length < 3) return;
                          setSheet(() => saving = true);
                          try {
                            await _db.from('local_events').insert({
                              'category': category,
                              'city': city,
                              'venue': venueCtrl.text.trim(),
                              'title': title,
                              'description': descCtrl.text.trim(),
                              'starts_at': startsAt.toUtc().toIso8601String(),
                              'is_free': isFree,
                              'created_by': _db.auth.currentUser!.id,
                            });
                            if (ctx.mounted) Navigator.pop(ctx, true);
                          } catch (e) {
                            setSheet(() => saving = false);
                            if (ctx.mounted) {
                              ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString())));
                            }
                          }
                        },
                  child: Text(saving ? '...' : l10n.tr('publish')),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    titleCtrl.dispose();
    venueCtrl.dispose();
    descCtrl.dispose();
    if (saved == true) _load();
  }

  String _formatDateTime(DateTime dt) {
    final l = dt.toLocal();
    final dd = l.day.toString().padLeft(2, '0');
    final mm = l.month.toString().padLeft(2, '0');
    final hh = l.hour.toString().padLeft(2, '0');
    final mi = l.minute.toString().padLeft(2, '0');
    return '$dd/$mm/${l.year} · $hh:$mi';
  }

  (IconData, Color, String) _alertMeta(String category, String severity, AppLocalizations l10n) {
    final color = severity == 'urgent'
        ? Colors.red.shade700
        : severity == 'warning'
            ? Colors.orange.shade700
            : Colors.teal.shade700;
    final icon = switch (category) {
      'rer_d' => Icons.train_outlined,
      'bus' => Icons.directions_bus_outlined,
      'roadworks' => Icons.construction_outlined,
      'water' => Icons.water_drop_outlined,
      'power' => Icons.bolt_outlined,
      'mairie' => Icons.account_balance_outlined,
      'lost_pet' => Icons.pets_outlined,
      'urgent_help' => Icons.volunteer_activism_outlined,
      _ => Icons.campaign_outlined,
    };
    return (icon, color, l10n.tr('alert_cat_$category'));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.tr('local_hub_title')),
        bottom: TabBar(
          controller: _tabs,
          tabs: [
            Tab(icon: const Icon(Icons.campaign_outlined, size: 18), text: l10n.tr('local_hub_alerts')),
            Tab(icon: const Icon(Icons.event_outlined, size: 18), text: l10n.tr('local_hub_events')),
            Tab(icon: const Icon(Icons.poll_outlined, size: 18), text: l10n.tr('local_hub_polls')),
          ],
        ),
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () {
          if (_tabs.index == 0) {
            _openCreateAlertSheet();
          } else if (_tabs.index == 1) {
            _openCreateEventSheet();
          } else {
            _openCreatePollSheet();
          }
        },
        icon: const Icon(Icons.add),
        label: Text(
          _tabs.index == 0
              ? l10n.tr('local_hub_new_alert')
              : _tabs.index == 1
                  ? l10n.tr('local_hub_new_event')
                  : l10n.tr('local_hub_new_poll'),
        ),
      ),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 2),
            child: Row(
              children: [
                ActionChip(
                  avatar: const Icon(Icons.local_offer_outlined, size: 16, color: Colors.deepOrange),
                  label: Text(l10n.isFrench ? 'Offres flash' : 'Flash Deals'),
                  onPressed: () => context.push('/flash-deals'),
                ),
                const SizedBox(width: 8),
                ActionChip(
                  avatar: const Icon(Icons.map_outlined, size: 16, color: Color(0xFF0F766E)),
                  label: Text(l10n.isFrench ? 'Carte' : 'Map'),
                  onPressed: () => context.push('/map'),
                ),
                const SizedBox(width: 8),
                ActionChip(
                  avatar: const Icon(Icons.groups_outlined, size: 16, color: Colors.indigo),
                  label: Text(l10n.isFrench ? 'Groupes' : 'Groups'),
                  onPressed: () => context.push('/groups'),
                ),
                const SizedBox(width: 8),
                ActionChip(
                  avatar: const Icon(Icons.military_tech_outlined, size: 16, color: Colors.amber),
                  label: Text(l10n.isFrench ? 'Badges' : 'Badges'),
                  onPressed: () => context.push('/badges'),
                ),
              ],
            ),
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 6),
            child: Row(
              children: _cities.map((city) {
                final selected = _selectedCity == city;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(city == 'ALL' ? l10n.tr('all') : city),
                    selected: selected,
                    onSelected: (_) {
                      if (_selectedCity == city) return;
                      setState(() => _selectedCity = city);
                      _load();
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(_error!)))
                    : TabBarView(
                        controller: _tabs,
                        children: [
                          _buildAlertsList(l10n),
                          _buildEventsList(l10n),
                          _buildPollsList(l10n),
                        ],
                      ),
          ),
        ],
      ),
    );
  }

  Widget _buildAlertsList(AppLocalizations l10n) {
    if (_alerts.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(28),
          children: [
            const Icon(Icons.verified_outlined, size: 48, color: Colors.teal),
            const SizedBox(height: 12),
            Text(
              l10n.tr('local_hub_no_alerts'),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 6),
            Text(
              l10n.tr('local_hub_no_alerts_sub'),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 92),
        itemCount: _alerts.length,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (ctx, i) {
          final a = _alerts[i];
          final (icon, color, catLabel) = _alertMeta(
            (a['category'] ?? '').toString(),
            (a['severity'] ?? 'info').toString(),
            l10n,
          );
          final created = DateTime.tryParse((a['created_at'] ?? '').toString());
          return Card(
            margin: EdgeInsets.zero,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(icon, size: 18, color: color),
                      const SizedBox(width: 6),
                      Text(
                        catLabel,
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: color),
                      ),
                      const Spacer(),
                      Text(
                        (a['city'] ?? '').toString(),
                        style: Theme.of(ctx).textTheme.labelSmall,
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    (a['title'] ?? '').toString(),
                    style: Theme.of(ctx).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  if ((a['body'] ?? '').toString().trim().isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text((a['body'] ?? '').toString()),
                  ],
                  if (created != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      _formatDateTime(created),
                      style: Theme.of(ctx).textTheme.labelSmall?.copyWith(color: Colors.grey.shade600),
                    ),
                  ],
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Future<void> _votePoll(String pollId, String optionId) async {
    if (!_isSignedIn) {
      _promptSignIn();
      return;
    }
    try {
      final res = await _db.rpc(
        'vote_local_poll',
        params: {'p_poll_id': pollId, 'p_option_id': optionId},
      );
      if (!mounted || res is! Map) return;
      setState(() {
        _myVotes[pollId] = optionId;
        final idx = _polls.indexWhere((p) => p['id'].toString() == pollId);
        if (idx != -1 && res['options'] is List) {
          _polls[idx] = {..._polls[idx], 'local_poll_options': res['options']};
        }
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _openCreatePollSheet() async {
    if (!_isSignedIn) {
      _promptSignIn();
      return;
    }
    final l10n = context.l10n;
    String city = _selectedCity == 'ALL' ? 'Évry-Courcouronnes' : _selectedCity;
    String topic = 'general';
    final qCtrl = TextEditingController();
    final optsCtrl = TextEditingController();
    bool saving = false;

    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(16, 8, 16, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  l10n.tr('local_hub_post_poll'),
                  style: Theme.of(ctx).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: city,
                  decoration: InputDecoration(labelText: l10n.tr('city')),
                  items: _cities.where((c) => c != 'ALL').map((c) => DropdownMenuItem(value: c, child: Text(c))).toList(),
                  onChanged: (v) => setSheet(() => city = v ?? city),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: topic,
                  decoration: InputDecoration(labelText: l10n.tr('category')),
                  items: const ['general', 'parents', 'sport', 'students', 'residence']
                      .map((t) => DropdownMenuItem(value: t, child: Text(t.toUpperCase())))
                      .toList(),
                  onChanged: (v) => setSheet(() => topic = v ?? topic),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: qCtrl,
                  maxLength: 200,
                  decoration: InputDecoration(labelText: l10n.tr('poll_question')),
                ),
                TextField(
                  controller: optsCtrl,
                  maxLines: 4,
                  decoration: InputDecoration(labelText: l10n.tr('poll_options_hint')),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: saving
                      ? null
                      : () async {
                          final q = qCtrl.text.trim();
                          final opts = optsCtrl.text
                              .split('\n')
                              .map((s) => s.trim())
                              .where((s) => s.isNotEmpty)
                              .take(6)
                              .toList();
                          if (q.length < 5 || opts.length < 2) return;
                          setSheet(() => saving = true);
                          try {
                            await _db.rpc('create_local_poll', params: {
                              'p_question': q,
                              'p_city': city,
                              'p_topic': topic,
                              'p_options': opts,
                            });
                            if (ctx.mounted) Navigator.pop(ctx, true);
                          } catch (e) {
                            setSheet(() => saving = false);
                            if (ctx.mounted) {
                              ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString())));
                            }
                          }
                        },
                  child: Text(saving ? '...' : l10n.tr('publish')),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    qCtrl.dispose();
    optsCtrl.dispose();
    if (saved == true) _load();
  }

  Widget _buildPollsList(AppLocalizations l10n) {
    if (_polls.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(28),
          children: [
            const Icon(Icons.poll_outlined, size: 48, color: Colors.teal),
            const SizedBox(height: 12),
            Text(
              l10n.tr('local_hub_no_polls'),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 6),
            Text(
              l10n.tr('local_hub_no_polls_sub'),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 92),
        itemCount: _polls.length,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (ctx, i) {
          final p = _polls[i];
          final pollId = p['id'].toString();
          final rawOpts = List<Map<String, dynamic>>.from(
            ((p['local_poll_options'] as List?) ?? []).map((o) => Map<String, dynamic>.from(o as Map)),
          )..sort((a, b) => ((a['sort_order'] as num?) ?? 0).compareTo((b['sort_order'] as num?) ?? 0));
          final totalVotes = rawOpts.fold<int>(0, (sum, o) => sum + ((o['vote_count'] as num?)?.toInt() ?? 0));
          final chosen = _myVotes[pollId];
          return Card(
            margin: EdgeInsets.zero,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Chip(
                        visualDensity: VisualDensity.compact,
                        label: Text((p['topic'] ?? 'general').toString().toUpperCase()),
                      ),
                      const Spacer(),
                      Text((p['city'] ?? '').toString(), style: Theme.of(ctx).textTheme.labelSmall),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    (p['question'] ?? '').toString(),
                    style: Theme.of(ctx).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 10),
                  ...rawOpts.map((opt) {
                    final oid = opt['id'].toString();
                    final vc = (opt['vote_count'] as num?)?.toInt() ?? 0;
                    final pct = totalVotes > 0 ? vc / totalVotes : 0.0;
                    final selected = chosen == oid;
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(10),
                        onTap: () => _votePoll(pollId, oid),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(
                              color: selected ? Colors.teal : Colors.grey.shade300,
                              width: selected ? 1.8 : 1,
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      (opt['label'] ?? '').toString(),
                                      style: TextStyle(fontWeight: selected ? FontWeight.w800 : FontWeight.w600),
                                    ),
                                  ),
                                  if (chosen != null)
                                    Text('${(pct * 100).round()}%', style: const TextStyle(fontWeight: FontWeight.w700)),
                                ],
                              ),
                              if (chosen != null) ...[
                                const SizedBox(height: 5),
                                LinearProgressIndicator(value: pct, minHeight: 5),
                              ],
                            ],
                          ),
                        ),
                      ),
                    );
                  }),
                  Text(
                    '$totalVotes ${l10n.tr('poll_votes')}',
                    style: Theme.of(ctx).textTheme.labelSmall?.copyWith(color: Colors.grey.shade600),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildEventsList(AppLocalizations l10n) {
    if (_events.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(28),
          children: [
            const Icon(Icons.event_available_outlined, size: 48, color: Colors.teal),
            const SizedBox(height: 12),
            Text(
              l10n.tr('local_hub_no_events'),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 6),
            Text(
              l10n.tr('local_hub_no_events_sub'),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 92),
        itemCount: _events.length,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (ctx, i) {
          final ev = _events[i];
          final id = ev['id'].toString();
          final going = _myRsvps.contains(id);
          final starts = DateTime.tryParse((ev['starts_at'] ?? '').toString());
          final rsvpCount = (ev['rsvp_count'] as num?)?.toInt() ?? 0;
          final cat = (ev['category'] ?? 'community').toString();
          return Card(
            margin: EdgeInsets.zero,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Chip(
                        visualDensity: VisualDensity.compact,
                        label: Text(l10n.tr('event_cat_$cat')),
                      ),
                      const SizedBox(width: 6),
                      if (ev['is_free'] == true)
                        Chip(
                          visualDensity: VisualDensity.compact,
                          backgroundColor: Colors.green.shade50,
                          label: Text(
                            l10n.tr('local_hub_free'),
                            style: TextStyle(color: Colors.green.shade900, fontWeight: FontWeight.w700),
                          ),
                        ),
                      const Spacer(),
                      Text((ev['city'] ?? '').toString(), style: Theme.of(ctx).textTheme.labelSmall),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    (ev['title'] ?? '').toString(),
                    style: Theme.of(ctx).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  if (starts != null) ...[
                    const SizedBox(height: 4),
                    Text(
                      '${_formatDateTime(starts)}${(ev['venue'] ?? '').toString().trim().isNotEmpty ? ' · ${ev['venue']}' : ''}',
                      style: Theme.of(ctx).textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w600),
                    ),
                  ],
                  if ((ev['description'] ?? '').toString().trim().isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text((ev['description'] ?? '').toString()),
                  ],
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Text(
                        '$rsvpCount ${l10n.tr('local_hub_going_count')}',
                        style: Theme.of(ctx).textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const Spacer(),
                      going
                          ? FilledButton.tonalIcon(
                              onPressed: () => _toggleRsvp(ev),
                              icon: const Icon(Icons.check, size: 16),
                              label: Text(l10n.tr('local_hub_going')),
                            )
                          : FilledButton.icon(
                              onPressed: () => _toggleRsvp(ev),
                              icon: const Icon(Icons.event_available, size: 16),
                              label: Text(l10n.tr('local_hub_rsvp')),
                            ),
                    ],
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
