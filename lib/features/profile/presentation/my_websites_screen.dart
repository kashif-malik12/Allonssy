import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:url_launcher/url_launcher.dart';

typedef WebsiteEntry = Map<String, dynamic>;

class MyWebsitesScreen extends StatefulWidget {
  const MyWebsitesScreen({super.key, this.fetch});

  final Future<List<WebsiteEntry>> Function()? fetch;

  @override
  State<MyWebsitesScreen> createState() => _MyWebsitesScreenState();
}

class _MyWebsitesScreenState extends State<MyWebsitesScreen> {
  static const _ink = Color(0xff103c39);
  static const _teal = Color(0xff08786d);

  bool _loading = true;
  bool _failed = false;
  List<WebsiteEntry> _sites = const [];

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';
  String _t(String en, String fr) => _fr ? fr : en;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final list = widget.fetch != null
          ? await widget.fetch!()
          : List<WebsiteEntry>.from(
              (await Supabase.instance.client.rpc('my_websites') as List? ?? [])
                  .map((e) => Map<String, dynamic>.from(e as Map)),
            );
      if (!mounted) return;
      setState(() {
        _sites = list;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _failed = true;
        _loading = false;
      });
    }
  }

  Future<void> _open(String? rawUrl) async {
    final uri = rawUrl == null ? null : Uri.tryParse(rawUrl);
    if (uri == null) return;
    final ok = await launchUrl(uri, webOnlyWindowName: '_blank');
    if (!ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(_t('Cannot open link', 'Lien indisponible'))),
      );
    }
  }

  Widget _badge(String label, Color bg, Color fg) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w700,
            color: fg,
          ),
        ),
      );

  Widget _siteCard(WebsiteEntry site) {
    final isRestaurant = site['kind'] == 'restaurant';
    final isTest = site['is_test'] == true;
    final enabled = site['enabled'] != false;
    final hasPos = site['has_pos'] == true && site['pos_url'] != null;
    final design = (site['template_name'] ?? 'Standard #1').toString();
    final name = (site['name'] ?? site['slug'] ?? '').toString();
    final liveUrl = site['live_url']?.toString();
    final adminUrl = site['admin_url']?.toString();
    final marketingUrl = site['marketing_url']?.toString();
    final posUrl = site['pos_url']?.toString();

    return Card(
      margin: const EdgeInsets.only(bottom: 14),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                CircleAvatar(
                  backgroundColor:
                      isRestaurant ? const Color(0xffffedd5) : const Color(0xffdef5eb),
                  foregroundColor: isRestaurant ? const Color(0xffc2410c) : _teal,
                  child: Icon(
                    isRestaurant ? Icons.restaurant : Icons.business_center_outlined,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        name,
                        style: const TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                          color: _ink,
                        ),
                      ),
                      if (liveUrl != null)
                        Text(
                          liveUrl.replaceFirst('https://', ''),
                          style: const TextStyle(
                            fontSize: 12,
                            color: Color(0xff596876),
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                _badge(
                  isRestaurant ? _t('Restaurant', 'Restaurant') : _t('Pro', 'Pro'),
                  const Color(0xfff1f5f9),
                  const Color(0xff334155),
                ),
                _badge(
                  !enabled
                      ? _t('Paused', 'Désactivé')
                      : isTest
                          ? _t('Test mode', 'Mode test')
                          : _t('Live', 'En ligne'),
                  !enabled
                      ? const Color(0xfff1f5f9)
                      : isTest
                          ? const Color(0xffffefce)
                          : const Color(0xffdef5eb),
                  !enabled
                      ? const Color(0xff596876)
                      : isTest
                          ? const Color(0xff8a4904)
                          : _teal,
                ),
                _badge(
                  _t('Design · $design', 'Design · $design'),
                  const Color(0xffe0f2fe),
                  const Color(0xff075985),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: _teal),
                  onPressed: adminUrl == null ? null : () => _open(adminUrl),
                  icon: const Icon(Icons.palette_outlined, size: 18),
                  label: Text(_t('Admin & Design', 'Admin & Design')),
                ),
                OutlinedButton.icon(
                  onPressed: marketingUrl == null ? null : () => _open(marketingUrl),
                  icon: const Icon(Icons.campaign_outlined, size: 18),
                  label: Text(_t('Marketing', 'Marketing')),
                ),
                if (hasPos)
                  OutlinedButton.icon(
                    onPressed: () => _open(posUrl),
                    icon: const Icon(Icons.point_of_sale_outlined, size: 18),
                    label: Text(_t('POS', 'Caisse POS')),
                  ),
                TextButton.icon(
                  onPressed: liveUrl == null ? null : () => _open(liveUrl),
                  icon: const Icon(Icons.open_in_new, size: 17),
                  label: Text(_t('View site', 'Voir le site')),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_t('My websites & marketing', 'Mes sites & marketing')),
        actions: [
          IconButton(
            tooltip: _t('Refresh', 'Actualiser'),
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 820),
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _failed
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              _t(
                                'Could not load your websites right now.',
                                'Impossible de charger vos sites pour le moment.',
                              ),
                              textAlign: TextAlign.center,
                            ),
                            const SizedBox(height: 12),
                            FilledButton(
                              onPressed: _load,
                              child: Text(_t('Retry', 'Réessayer')),
                            ),
                          ],
                        ),
                      ),
                    )
                  : _sites.isEmpty
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: Text(
                              _t(
                                'No website is assigned to your account yet. Contact Allonssy to activate your website, design editor, and marketing portal.',
                                'Aucun site web n’est encore attribué à votre compte. Contactez Allonssy pour activer votre site, l’éditeur de design et le portail marketing.',
                              ),
                              textAlign: TextAlign.center,
                            ),
                          ),
                        )
                      : ListView(
                          padding: const EdgeInsets.all(16),
                          children: [
                            Padding(
                              padding: const EdgeInsets.only(bottom: 12),
                              child: Text(
                                _t(
                                  'Manage your website info, switch designs, launch marketing campaigns, and access your POS.',
                                  'Modifiez les infos de votre site, changez de design, gérez votre marketing et accédez à votre caisse POS.',
                                ),
                                style: const TextStyle(
                                  fontSize: 13,
                                  color: Color(0xff596876),
                                ),
                              ),
                            ),
                            for (final site in _sites) _siteCard(site),
                          ],
                        ),
        ),
      ),
    );
  }
}
