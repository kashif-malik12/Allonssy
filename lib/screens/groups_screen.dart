import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class GroupsScreen extends StatefulWidget {
  const GroupsScreen({super.key});

  @override
  State<GroupsScreen> createState() => _GroupsScreenState();
}

class _GroupsScreenState extends State<GroupsScreen> {
  final _db = Supabase.instance.client;
  static const _cities = [
    'ALL',
    'Évry-Courcouronnes',
    'Ris-Orangis',
    'Grigny',
  ];

  String _city = 'ALL';
  String _category = 'ALL';
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _groups = [];
  Set<String> _myGroupIds = {};

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';
  String _t(String en, String fr) => _fr ? fr : en;
  bool get _signedIn => _db.auth.currentUser != null;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      var q = _db
          .from('local_groups')
          .select('id, name, description, city, category, is_private, member_count, created_at');
      if (_city != 'ALL') q = q.eq('city', _city);
      if (_category != 'ALL') q = q.eq('category', _category);

      final uid = _db.auth.currentUser?.id;
      final res = await Future.wait<dynamic>([
        q.order('member_count', ascending: false).limit(60),
        uid == null
            ? Future.value(<dynamic>[])
            : _db
                .from('local_group_members')
                .select('group_id')
                .eq('user_id', uid),
      ]);

      if (!mounted) return;
      setState(() {
        _groups = List<Map<String, dynamic>>.from(
          (res[0] as List).map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _myGroupIds = {
          for (final r in (res[1] as List))
            if (r is Map && r['group_id'] != null) r['group_id'].toString(),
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

  Future<void> _toggleJoin(String groupId) async {
    if (!_signedIn) {
      context.push('/login');
      return;
    }
    try {
      final res = await _db.rpc('toggle_local_group_membership', params: {
        'p_group_id': groupId,
      });
      if (!mounted) return;
      final map = Map<String, dynamic>.from(res as Map);
      final joined = map['joined'] == true;
      final count = (map['member_count'] as num?)?.toInt() ?? 0;
      setState(() {
        if (joined) {
          _myGroupIds.add(groupId);
        } else {
          _myGroupIds.remove(groupId);
        }
        final idx = _groups.indexWhere((g) => g['id'].toString() == groupId);
        if (idx != -1) {
          _groups[idx] = {..._groups[idx], 'member_count': count};
        }
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _openCreateSheet() async {
    if (!_signedIn) {
      context.push('/login');
      return;
    }
    String city = _city == 'ALL' ? 'Évry-Courcouronnes' : _city;
    String category = 'neighbourhood';
    final nameCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    bool saving = false;

    final createdId = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(
            16,
            16,
            16,
            MediaQuery.of(ctx).viewInsets.bottom + 20,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  _t('Create a local group', 'Créer un groupe local'),
                  style: Theme.of(ctx)
                      .textTheme
                      .titleLarge
                      ?.copyWith(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: nameCtrl,
                  maxLength: 80,
                  decoration: InputDecoration(
                    labelText: _t('Group name', 'Nom du groupe'),
                    border: const OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: city,
                  decoration: InputDecoration(
                    labelText: _t('City', 'Ville'),
                    border: const OutlineInputBorder(),
                  ),
                  items: _cities
                      .where((c) => c != 'ALL')
                      .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                      .toList(),
                  onChanged: (v) => setSheet(() => city = v ?? city),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: category,
                  decoration: InputDecoration(
                    labelText: _t('Topic', 'Thème'),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    'neighbourhood',
                    'residence',
                    'school_parents',
                    'mutual_aid',
                    'sports',
                    'carpool',
                  ]
                      .map((c) => DropdownMenuItem(
                            value: c,
                            child: Text(_catLabel(c)),
                          ))
                      .toList(),
                  onChanged: (v) => setSheet(() => category = v ?? category),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: descCtrl,
                  maxLines: 2,
                  maxLength: 500,
                  decoration: InputDecoration(
                    labelText: _t('Description', 'Description'),
                    border: const OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: saving
                      ? null
                      : () async {
                          final name = nameCtrl.text.trim();
                          if (name.length < 3) return;
                          setSheet(() => saving = true);
                          try {
                            final res =
                                await _db.rpc('create_local_group', params: {
                              'p_name': name,
                              'p_description': descCtrl.text.trim(),
                              'p_city': city,
                              'p_category': category,
                              'p_is_private': false,
                            });
                            final map = Map<String, dynamic>.from(res as Map);
                            if (ctx.mounted) {
                              Navigator.pop(ctx, map['id']?.toString());
                            }
                          } catch (e) {
                            setSheet(() => saving = false);
                            if (ctx.mounted) {
                              ScaffoldMessenger.of(ctx).showSnackBar(
                                  SnackBar(content: Text(e.toString())));
                            }
                          }
                        },
                  child: Text(saving ? '...' : _t('Create', 'Créer')),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    nameCtrl.dispose();
    descCtrl.dispose();
    if (createdId != null && mounted) {
      await _load();
      if (mounted) context.push('/groups/$createdId');
    }
  }

  String _catLabel(String c) {
    switch (c) {
      case 'neighbourhood':
        return _t('Neighbourhood', 'Quartier');
      case 'residence':
        return _t('Residence', 'Résidence');
      case 'school_parents':
        return _t('Parents & Schools', 'Parents & Écoles');
      case 'mutual_aid':
        return _t('Mutual Aid', 'Entraide');
      case 'sports':
        return _t('Sports', 'Sport');
      case 'carpool':
        return _t('Carpool', 'Covoiturage');
      default:
        return c;
    }
  }

  IconData _catIcon(String c) {
    switch (c) {
      case 'residence':
        return Icons.apartment_outlined;
      case 'school_parents':
        return Icons.school_outlined;
      case 'mutual_aid':
        return Icons.volunteer_activism_outlined;
      case 'sports':
        return Icons.directions_run_outlined;
      case 'carpool':
        return Icons.directions_car_outlined;
      default:
        return Icons.groups_outlined;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_t('Local Groups', 'Groupes locaux')),
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openCreateSheet,
        icon: const Icon(Icons.group_add_outlined),
        label: Text(_t('New group', 'Créer')),
      ),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
            child: Row(
              children: _cities.map((c) {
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
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
            child: Row(
              children: [
                'ALL',
                'neighbourhood',
                'residence',
                'school_parents',
                'mutual_aid',
                'sports',
                'carpool',
              ].map((c) {
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: FilterChip(
                    label: Text(c == 'ALL' ? _t('All topics', 'Tous') : _catLabel(c)),
                    selected: _category == c,
                    onSelected: (_) {
                      setState(() => _category = c);
                      _load();
                    },
                    showCheckmark: false,
                  ),
                );
              }).toList(),
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(child: Text(_error!))
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: ListView.builder(
                          padding: const EdgeInsets.fromLTRB(12, 12, 12, 88),
                          itemCount: _groups.length,
                          itemBuilder: (_, i) {
                            final g = _groups[i];
                            final id = g['id'].toString();
                            final joined = _myGroupIds.contains(id);
                            return Card(
                              margin: const EdgeInsets.only(bottom: 10),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(16),
                              ),
                              child: ListTile(
                                contentPadding: const EdgeInsets.all(14),
                                leading: CircleAvatar(
                                  backgroundColor:
                                      const Color(0xFF0F766E).withValues(alpha: 0.12),
                                  foregroundColor: const Color(0xFF0F766E),
                                  child: Icon(_catIcon(
                                      (g['category'] ?? '').toString())),
                                ),
                                title: Text(
                                  (g['name'] ?? '').toString(),
                                  style: const TextStyle(
                                      fontWeight: FontWeight.w800),
                                ),
                                subtitle: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const SizedBox(height: 3),
                                    Text(
                                      (g['description'] ?? '').toString(),
                                      maxLines: 2,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      '${g['city']} · ${_catLabel((g['category'] ?? '').toString())} · ${g['member_count'] ?? 0} ${_t('members', 'membres')}',
                                      style: const TextStyle(
                                          fontSize: 11, color: Colors.black54),
                                    ),
                                  ],
                                ),
                                trailing: joined
                                    ? OutlinedButton(
                                        onPressed: () => _toggleJoin(id),
                                        child: Text(_t('Joined', 'Membre')),
                                      )
                                    : FilledButton(
                                        style: FilledButton.styleFrom(
                                          backgroundColor:
                                              const Color(0xFF0F766E),
                                        ),
                                        onPressed: () => _toggleJoin(id),
                                        child: Text(_t('Join', 'Rejoindre')),
                                      ),
                                onTap: () => context.push('/groups/$id'),
                              ),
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

class GroupDetailScreen extends StatefulWidget {
  const GroupDetailScreen({super.key, required this.groupId});

  final String groupId;

  @override
  State<GroupDetailScreen> createState() => _GroupDetailScreenState();
}

class _GroupDetailScreenState extends State<GroupDetailScreen> {
  final _db = Supabase.instance.client;
  final _msgCtrl = TextEditingController();

  bool _loading = true;
  bool _sending = false;
  bool _joined = false;
  Map<String, dynamic>? _group;
  List<Map<String, dynamic>> _posts = [];

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';
  String _t(String en, String fr) => _fr ? fr : en;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final uid = _db.auth.currentUser?.id;
      final res = await Future.wait<dynamic>([
        _db
            .from('local_groups')
            .select('id, name, description, city, category, member_count')
            .eq('id', widget.groupId)
            .maybeSingle(),
        _db
            .from('local_group_posts')
            .select('id, author_id, content, created_at')
            .eq('group_id', widget.groupId)
            .order('created_at', ascending: false)
            .limit(80),
        uid == null
            ? Future.value(null)
            : _db
                .from('local_group_members')
                .select('group_id')
                .eq('group_id', widget.groupId)
                .eq('user_id', uid)
                .maybeSingle(),
      ]);

      final posts = List<Map<String, dynamic>>.from(
        (res[1] as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)),
      );
      final authorIds = {
        for (final p in posts)
          if (p['author_id'] != null) p['author_id'].toString(),
      };
      final names = <String, String>{};
      if (authorIds.isNotEmpty) {
        final profs = await _db
            .from('profiles')
            .select('id, full_name, business_name')
            .inFilter('id', authorIds.toList());
        for (final p in (profs as List)) {
          final m = Map<String, dynamic>.from(p as Map);
          final name = (m['full_name'] ?? m['business_name'] ?? 'Voisin')
              .toString()
              .trim();
          names[m['id'].toString()] = name.isEmpty ? 'Voisin' : name;
        }
      }

      if (!mounted) return;
      setState(() {
        _group = res[0] == null ? null : Map<String, dynamic>.from(res[0] as Map);
        _joined = res[2] != null;
        _posts = posts
            .map((p) => {
                  ...p,
                  'author_name': names[p['author_id']?.toString()] ?? 'Voisin',
                })
            .toList();
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  Future<void> _toggleJoin() async {
    if (_db.auth.currentUser == null) {
      context.push('/login');
      return;
    }
    try {
      await _db.rpc('toggle_local_group_membership', params: {
        'p_group_id': widget.groupId,
      });
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _sendPost() async {
    final text = _msgCtrl.text.trim();
    if (text.length < 2 || _sending) return;
    setState(() => _sending = true);
    try {
      await _db.from('local_group_posts').insert({
        'group_id': widget.groupId,
        'author_id': _db.auth.currentUser!.id,
        'content': text,
      });
      _msgCtrl.clear();
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final g = _group;
    return Scaffold(
      appBar: AppBar(
        title: Text(g?['name']?.toString() ?? _t('Group', 'Groupe')),
        actions: [
          if (g != null)
            TextButton(
              onPressed: _toggleJoin,
              child: Text(_joined ? _t('Leave', 'Quitter') : _t('Join', 'Rejoindre')),
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : g == null
              ? Center(child: Text(_t('Group not found', 'Groupe introuvable')))
              : Column(
                  children: [
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(14),
                      color: const Color(0xFFF1F5F9),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            (g['description'] ?? '').toString(),
                            style: const TextStyle(fontSize: 13),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            '${g['city']} · ${g['member_count'] ?? 0} ${_t('members', 'membres')}',
                            style: const TextStyle(
                                fontSize: 12, color: Colors.black54),
                          ),
                        ],
                      ),
                    ),
                    Expanded(
                      child: _posts.isEmpty
                          ? Center(
                              child: Text(_t(
                                'No messages yet. Say hello to your neighbours!',
                                'Aucun message pour l’instant. Dites bonjour à vos voisins !',
                              )),
                            )
                          : RefreshIndicator(
                              onRefresh: _load,
                              child: ListView.builder(
                                padding: const EdgeInsets.all(12),
                                itemCount: _posts.length,
                                itemBuilder: (_, i) {
                                  final p = _posts[i];
                                  return Card(
                                    margin: const EdgeInsets.only(bottom: 8),
                                    child: Padding(
                                      padding: const EdgeInsets.all(12),
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            (p['author_name'] ?? 'Voisin')
                                                .toString(),
                                            style: const TextStyle(
                                              fontWeight: FontWeight.w800,
                                              fontSize: 13,
                                              color: Color(0xFF0F766E),
                                            ),
                                          ),
                                          const SizedBox(height: 4),
                                          Text((p['content'] ?? '').toString()),
                                        ],
                                      ),
                                    ),
                                  );
                                },
                              ),
                            ),
                    ),
                    SafeArea(
                      top: false,
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
                        child: _joined
                            ? Row(
                                children: [
                                  Expanded(
                                    child: TextField(
                                      controller: _msgCtrl,
                                      decoration: InputDecoration(
                                        hintText: _t('Write to the group...',
                                            'Écrire au groupe...'),
                                        border: const OutlineInputBorder(),
                                        isDense: true,
                                      ),
                                      onSubmitted: (_) => _sendPost(),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  IconButton.filled(
                                    style: IconButton.styleFrom(
                                      backgroundColor: const Color(0xFF0F766E),
                                    ),
                                    onPressed: _sending ? null : _sendPost,
                                    icon: const Icon(Icons.send),
                                  ),
                                ],
                              )
                            : SizedBox(
                                width: double.infinity,
                                child: FilledButton(
                                  style: FilledButton.styleFrom(
                                    backgroundColor: const Color(0xFF0F766E),
                                  ),
                                  onPressed: _toggleJoin,
                                  child: Text(_t('Join group to post',
                                      'Rejoindre pour participer')),
                                ),
                              ),
                      ),
                    ),
                  ],
                ),
    );
  }
}
