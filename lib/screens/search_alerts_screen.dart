import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../core/localization/app_localizations.dart';

/// Saved Marketplace Search Alerts (keyword, city, max price, free/giveaway only).
class SearchAlertsScreen extends StatefulWidget {
  const SearchAlertsScreen({super.key});

  @override
  State<SearchAlertsScreen> createState() => _SearchAlertsScreenState();
}

class _SearchAlertsScreenState extends State<SearchAlertsScreen> {
  final _db = Supabase.instance.client;
  bool _loading = true;
  List<Map<String, dynamic>> _alerts = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final uid = _db.auth.currentUser?.id;
    if (uid == null) {
      setState(() {
        _alerts = [];
        _loading = false;
      });
      return;
    }
    setState(() => _loading = true);
    try {
      final rows = await _db
          .from('saved_search_alerts')
          .select('id, keyword, category, city, max_price, free_only, active, created_at')
          .eq('user_id', uid)
          .order('created_at', ascending: false);
      if (!mounted) return;
      setState(() {
        _alerts = List<Map<String, dynamic>>.from(
          (rows as List).map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  Future<void> _createAlert() async {
    final uid = _db.auth.currentUser?.id;
    final l10n = context.l10n;
    if (uid == null) {
      context.push('/login');
      return;
    }
    final kwCtrl = TextEditingController();
    final priceCtrl = TextEditingController();
    String city = 'Évry-Courcouronnes';
    bool freeOnly = false;
    bool saving = false;

    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(16, 8, 16, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                l10n.tr('search_alerts_new'),
                style: Theme.of(ctx).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: kwCtrl,
                maxLength: 80,
                decoration: InputDecoration(labelText: l10n.tr('search_alerts_keyword')),
              ),
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: city,
                decoration: InputDecoration(labelText: l10n.tr('city')),
                items: const ['Évry-Courcouronnes', 'Ris-Orangis', 'Grigny']
                    .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                    .toList(),
                onChanged: (v) => setSheet(() => city = v ?? city),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: priceCtrl,
                enabled: !freeOnly,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(labelText: l10n.tr('search_alerts_max_price')),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.tr('free_giveaway_only')),
                value: freeOnly,
                onChanged: (v) => setSheet(() => freeOnly = v),
              ),
              const SizedBox(height: 8),
              FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        final kw = kwCtrl.text.trim();
                        if (kw.isEmpty && !freeOnly) return;
                        setSheet(() => saving = true);
                        final maxP = freeOnly ? 0 : double.tryParse(priceCtrl.text.replaceAll(',', '.'));
                        try {
                          await _db.from('saved_search_alerts').insert({
                            'user_id': uid,
                            'keyword': kw,
                            'city': city,
                            'max_price': maxP,
                            'free_only': freeOnly,
                          });
                          if (ctx.mounted) Navigator.pop(ctx, true);
                        } catch (_) {
                          setSheet(() => saving = false);
                        }
                      },
                child: Text(saving ? '...' : l10n.tr('save')),
              ),
            ],
          ),
        ),
      ),
    );
    kwCtrl.dispose();
    priceCtrl.dispose();
    if (ok == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final signedIn = _db.auth.currentUser != null;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.tr('search_alerts_title'))),
      floatingActionButton: signedIn
          ? FloatingActionButton.extended(
              onPressed: _createAlert,
              icon: const Icon(Icons.add_alert_outlined),
              label: Text(l10n.tr('search_alerts_new')),
            )
          : null,
      body: !signedIn
          ? Center(
              child: FilledButton(
                onPressed: () => context.push('/login'),
                child: Text(l10n.tr('sign_in')),
              ),
            )
          : _loading
              ? const Center(child: CircularProgressIndicator())
              : _alerts.isEmpty
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text(
                          l10n.tr('search_alerts_empty'),
                          textAlign: TextAlign.center,
                        ),
                      ),
                    )
                  : ListView.separated(
                      padding: const EdgeInsets.fromLTRB(12, 12, 12, 88),
                      itemCount: _alerts.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 8),
                      itemBuilder: (ctx, i) {
                        final a = _alerts[i];
                        final kw = (a['keyword'] ?? '').toString();
                        final maxP = a['max_price'];
                        return Card(
                          margin: EdgeInsets.zero,
                          child: ListTile(
                            leading: const Icon(Icons.notifications_active_outlined, color: Colors.teal),
                            title: Text(
                              kw.isEmpty ? l10n.tr('free_giveaway_only') : kw,
                              style: const TextStyle(fontWeight: FontWeight.w700),
                            ),
                            subtitle: Text(
                              [
                                if (a['city'] != null) a['city'].toString(),
                                if (a['free_only'] == true) l10n.tr('free_giveaway_only'),
                                if (a['free_only'] != true && maxP != null) '≤ $maxP €',
                              ].join(' · '),
                            ),
                            trailing: IconButton(
                              icon: const Icon(Icons.delete_outline),
                              onPressed: () async {
                                await _db.from('saved_search_alerts').delete().eq('id', a['id']);
                                _load();
                              },
                            ),
                          ),
                        );
                      },
                    ),
    );
  }
}
