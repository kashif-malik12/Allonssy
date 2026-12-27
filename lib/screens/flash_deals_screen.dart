import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class FlashDealsScreen extends StatefulWidget {
  const FlashDealsScreen({super.key});

  @override
  State<FlashDealsScreen> createState() => _FlashDealsScreenState();
}

class _FlashDealsScreenState extends State<FlashDealsScreen> {
  final _db = Supabase.instance.client;

  static const _cities = [
    'ALL',
    'Évry-Courcouronnes',
    'Ris-Orangis',
    'Grigny',
  ];

  String _city = 'ALL';
  String _type = 'ALL';
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _deals = [];
  Map<String, String> _myClaims = {};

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
          .from('local_flash_deals')
          .select(
              'id, creator_id, title, description, deal_type, original_price, deal_price, quantity_total, quantity_claimed, pickup_window, city, expires_at')
          .eq('is_active', true)
          .gt('expires_at', DateTime.now().toUtc().toIso8601String());
      if (_city != 'ALL') q = q.eq('city', _city);
      if (_type != 'ALL') q = q.eq('deal_type', _type);

      final uid = _db.auth.currentUser?.id;
      final res = await Future.wait<dynamic>([
        q.order('expires_at', ascending: true).limit(60),
        uid == null
            ? Future.value(<dynamic>[])
            : _db
                .from('local_flash_deal_claims')
                .select('deal_id, claim_code')
                .eq('user_id', uid),
      ]);

      if (!mounted) return;
      setState(() {
        _deals = List<Map<String, dynamic>>.from(
          (res[0] as List).map((e) => Map<String, dynamic>.from(e as Map)),
        );
        _myClaims = {
          for (final r in (res[1] as List))
            if (r is Map && r['deal_id'] != null)
              r['deal_id'].toString(): (r['claim_code'] ?? '').toString(),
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

  Future<void> _claimDeal(Map<String, dynamic> deal) async {
    if (!_signedIn) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(_t(
            'Sign in to reserve a flash deal.',
            'Connectez-vous pour réserver une offre flash.',
          )),
          action: SnackBarAction(
            label: _t('Sign in', 'Connexion'),
            onPressed: () => context.push('/login'),
          ),
        ),
      );
      return;
    }

    try {
      final res = await _db.rpc('claim_flash_deal', params: {
        'p_deal_id': deal['id'],
      });
      final map = Map<String, dynamic>.from(res as Map);
      if (!mounted) return;
      if (map['ok'] == true) {
        final code = (map['claim_code'] ?? '').toString();
        await showDialog<void>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text(_t('Reserved!', 'Réservé !')),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(_t(
                  'Show this pickup code on site:',
                  'Présentez ce code lors du retrait :',
                )),
                const SizedBox(height: 12),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFE6F4F1),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFF0F766E)),
                  ),
                  child: SelectableText(
                    code,
                    style: const TextStyle(
                      fontSize: 26,
                      fontWeight: FontWeight.w900,
                      letterSpacing: 4,
                      color: Color(0xFF0F766E),
                    ),
                  ),
                ),
                if ((deal['pickup_window'] ?? '').toString().isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Text(
                    '${_t('Pickup', 'Retrait')}: ${deal['pickup_window']}',
                    style: const TextStyle(fontSize: 13),
                  ),
                ],
              ],
            ),
            actions: [
              FilledButton(
                onPressed: () => Navigator.pop(ctx),
                child: Text(_t('Done', 'OK')),
              ),
            ],
          ),
        );
        _load();
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(map['reason'] == 'sold_out'
                ? _t('Sorry, sold out!', 'Désolé, épuisé !')
                : _t('Deal no longer available.', 'Offre indisponible.')),
          ),
        );
        _load();
      }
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
    String dealType = 'surprise_basket';
    String city = _city == 'ALL' ? 'Évry-Courcouronnes' : _city;
    int hoursValid = 6;
    final titleCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    final origCtrl = TextEditingController();
    final priceCtrl = TextEditingController();
    final qtyCtrl = TextEditingController(text: '5');
    final pickupCtrl = TextEditingController(text: '18:00 - 20:00');
    bool saving = false;

    final created = await showModalBottomSheet<bool>(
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
                  _t('Publish a Flash Deal', 'Publier une offre flash'),
                  style: Theme.of(ctx)
                      .textTheme
                      .titleLarge
                      ?.copyWith(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: dealType,
                  decoration: InputDecoration(
                    labelText: _t('Type', 'Type'),
                    border: const OutlineInputBorder(),
                  ),
                  items: [
                    DropdownMenuItem(
                      value: 'surprise_basket',
                      child: Text(_t('Anti-waste basket', 'Panier anti-gaspi')),
                    ),
                    DropdownMenuItem(
                      value: 'lunch_special',
                      child: Text(_t('Lunch special', 'Menu du midi')),
                    ),
                    DropdownMenuItem(
                      value: 'flash_promo',
                      child: Text(_t('Flash promo', 'Promo flash')),
                    ),
                  ],
                  onChanged: (v) => setSheet(() => dealType = v ?? dealType),
                ),
                const SizedBox(height: 10),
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
                TextField(
                  controller: titleCtrl,
                  maxLength: 120,
                  decoration: InputDecoration(
                    labelText: _t('Title', 'Titre'),
                    hintText: _t('e.g. Surprise bakery bag',
                        'ex. Panier surprise boulangerie'),
                    border: const OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 6),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: priceCtrl,
                        keyboardType: const TextInputType.numberWithOptions(
                            decimal: true),
                        decoration: InputDecoration(
                          labelText: _t('Deal price (€)', 'Prix flash (€)'),
                          border: const OutlineInputBorder(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: origCtrl,
                        keyboardType: const TextInputType.numberWithOptions(
                            decimal: true),
                        decoration: InputDecoration(
                          labelText: _t('Original (€)', 'Prix initial (€)'),
                          border: const OutlineInputBorder(),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: qtyCtrl,
                        keyboardType: TextInputType.number,
                        decoration: InputDecoration(
                          labelText: _t('Quantity', 'Quantité'),
                          border: const OutlineInputBorder(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: DropdownButtonFormField<int>(
                        initialValue: hoursValid,
                        decoration: InputDecoration(
                          labelText: _t('Valid for', 'Durée'),
                          border: const OutlineInputBorder(),
                        ),
                        items: [3, 6, 12, 24]
                            .map((h) => DropdownMenuItem(
                                  value: h,
                                  child: Text('${h}h'),
                                ))
                            .toList(),
                        onChanged: (v) =>
                            setSheet(() => hoursValid = v ?? hoursValid),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: pickupCtrl,
                  decoration: InputDecoration(
                    labelText: _t('Pickup window', 'Créneau de retrait'),
                    border: const OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: descCtrl,
                  maxLines: 2,
                  maxLength: 800,
                  decoration: InputDecoration(
                    labelText: _t('Details (optional)', 'Détails (optionnel)'),
                    border: const OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: saving
                      ? null
                      : () async {
                          final title = titleCtrl.text.trim();
                          final price = double.tryParse(
                              priceCtrl.text.trim().replaceAll(',', '.'));
                          final orig = double.tryParse(
                              origCtrl.text.trim().replaceAll(',', '.'));
                          final qty =
                              int.tryParse(qtyCtrl.text.trim())?.clamp(1, 500) ??
                                  1;
                          if (title.length < 3 || price == null) return;
                          setSheet(() => saving = true);
                          try {
                            await _db.from('local_flash_deals').insert({
                              'creator_id': _db.auth.currentUser!.id,
                              'title': title,
                              'description': descCtrl.text.trim(),
                              'deal_type': dealType,
                              'original_price': orig,
                              'deal_price': price,
                              'quantity_total': qty,
                              'pickup_window': pickupCtrl.text.trim(),
                              'city': city,
                              'expires_at': DateTime.now()
                                  .toUtc()
                                  .add(Duration(hours: hoursValid))
                                  .toIso8601String(),
                            });
                            if (ctx.mounted) Navigator.pop(ctx, true);
                          } catch (e) {
                            setSheet(() => saving = false);
                            if (ctx.mounted) {
                              ScaffoldMessenger.of(ctx).showSnackBar(
                                  SnackBar(content: Text(e.toString())));
                            }
                          }
                        },
                  child: Text(saving ? '...' : _t('Publish deal', 'Publier')),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    titleCtrl.dispose();
    descCtrl.dispose();
    origCtrl.dispose();
    priceCtrl.dispose();
    qtyCtrl.dispose();
    pickupCtrl.dispose();
    if (created == true) _load();
  }

  String _timeLeft(String? iso) {
    final exp = DateTime.tryParse(iso ?? '')?.toLocal();
    if (exp == null) return '';
    final diff = exp.difference(DateTime.now());
    if (diff.isNegative) return _t('Expired', 'Expiré');
    if (diff.inHours >= 1) {
      return '${diff.inHours}h ${(diff.inMinutes % 60).toString().padLeft(2, '0')}m';
    }
    return '${diff.inMinutes.clamp(1, 59)} min';
  }

  String _typeLabel(String type) {
    switch (type) {
      case 'surprise_basket':
        return _t('Anti-waste', 'Anti-gaspi');
      case 'lunch_special':
        return _t('Lunch', 'Midi');
      case 'flash_promo':
        return _t('Flash', 'Flash');
      default:
        return type;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_t('Flash Deals & Anti-Waste', 'Bons plans & Anti-gaspi')),
        actions: [
          IconButton(
            tooltip: _t('Map', 'Carte'),
            icon: const Icon(Icons.map_outlined),
            onPressed: () => context.push('/map?layer=flash_deal'),
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openCreateSheet,
        icon: const Icon(Icons.local_offer_outlined),
        label: Text(_t('New deal', 'Publier')),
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
                ('ALL', _t('All types', 'Tous')),
                ('surprise_basket', _t('Anti-waste', 'Anti-gaspi')),
                ('lunch_special', _t('Lunch special', 'Menu du midi')),
                ('flash_promo', _t('Flash promo', 'Promo flash')),
              ].map((pair) {
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: FilterChip(
                    label: Text(pair.$2),
                    selected: _type == pair.$1,
                    onSelected: (_) {
                      setState(() => _type = pair.$1);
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
                    : _deals.isEmpty
                        ? Center(
                            child: Padding(
                              padding: const EdgeInsets.all(24),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(Icons.local_offer_outlined,
                                      size: 48, color: Colors.black38),
                                  const SizedBox(height: 12),
                                  Text(
                                    _t('No active flash deals right now',
                                        'Aucune offre flash en ce moment'),
                                    style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                        fontSize: 16),
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    _t(
                                      'Local bakeries, restaurants and shops can post surprise baskets and lunch specials here.',
                                      'Boulangeries, restos et commerces peuvent publier ici leurs paniers anti-gaspi et menus du midi.',
                                    ),
                                    textAlign: TextAlign.center,
                                    style:
                                        const TextStyle(color: Colors.black54),
                                  ),
                                ],
                              ),
                            ),
                          )
                        : RefreshIndicator(
                            onRefresh: _load,
                            child: ListView.builder(
                              padding: const EdgeInsets.fromLTRB(12, 12, 12, 88),
                              itemCount: _deals.length,
                              itemBuilder: (_, i) {
                                final d = _deals[i];
                                final id = d['id'].toString();
                                final total = (d['quantity_total'] as num?)?.toInt() ?? 0;
                                final claimed = (d['quantity_claimed'] as num?)?.toInt() ?? 0;
                                final remaining = (total - claimed).clamp(0, total);
                                final orig = (d['original_price'] as num?)?.toDouble();
                                final price = (d['deal_price'] as num?)?.toDouble() ?? 0;
                                final discountPct = (orig != null && orig > price && orig > 0)
                                    ? (((orig - price) / orig) * 100).round()
                                    : null;
                                final myCode = _myClaims[id];

                                return Card(
                                  margin: const EdgeInsets.only(bottom: 12),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(18),
                                  ),
                                  child: Padding(
                                    padding: const EdgeInsets.all(16),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            Container(
                                              padding: const EdgeInsets.symmetric(
                                                  horizontal: 8, vertical: 3),
                                              decoration: BoxDecoration(
                                                color: Colors.orange.shade100,
                                                borderRadius:
                                                    BorderRadius.circular(8),
                                              ),
                                              child: Text(
                                                _typeLabel(
                                                    (d['deal_type'] ?? '').toString()),
                                                style: TextStyle(
                                                  fontSize: 11,
                                                  fontWeight: FontWeight.w800,
                                                  color: Colors.orange.shade900,
                                                ),
                                              ),
                                            ),
                                            if (discountPct != null) ...[
                                              const SizedBox(width: 6),
                                              Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                        horizontal: 7,
                                                        vertical: 3),
                                                decoration: BoxDecoration(
                                                  color: Colors.red.shade600,
                                                  borderRadius:
                                                      BorderRadius.circular(8),
                                                ),
                                                child: Text(
                                                  '-$discountPct%',
                                                  style: const TextStyle(
                                                    fontSize: 11,
                                                    fontWeight: FontWeight.w900,
                                                    color: Colors.white,
                                                  ),
                                                ),
                                              ),
                                            ],
                                            const Spacer(),
                                            Icon(Icons.timer_outlined,
                                                size: 14,
                                                color: Colors.red.shade700),
                                            const SizedBox(width: 4),
                                            Text(
                                              _timeLeft(
                                                  d['expires_at']?.toString()),
                                              style: TextStyle(
                                                fontSize: 12,
                                                fontWeight: FontWeight.w700,
                                                color: Colors.red.shade700,
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 10),
                                        Text(
                                          (d['title'] ?? '').toString(),
                                          style: const TextStyle(
                                            fontSize: 17,
                                            fontWeight: FontWeight.w800,
                                          ),
                                        ),
                                        if ((d['description'] ?? '')
                                            .toString()
                                            .isNotEmpty) ...[
                                          const SizedBox(height: 4),
                                          Text(
                                            d['description'].toString(),
                                            style: const TextStyle(
                                                color: Colors.black54,
                                                fontSize: 13),
                                          ),
                                        ],
                                        const SizedBox(height: 10),
                                        Row(
                                          children: [
                                            Text(
                                              '${price.toStringAsFixed(2)} €',
                                              style: const TextStyle(
                                                fontSize: 20,
                                                fontWeight: FontWeight.w900,
                                                color: Color(0xFF0F766E),
                                              ),
                                            ),
                                            if (orig != null && orig > price) ...[
                                              const SizedBox(width: 8),
                                              Text(
                                                '${orig.toStringAsFixed(2)} €',
                                                style: const TextStyle(
                                                  decoration: TextDecoration
                                                      .lineThrough,
                                                  color: Colors.black45,
                                                ),
                                              ),
                                            ],
                                            const Spacer(),
                                            Text(
                                              '$remaining/$total ${_t('left', 'restant(s)')}',
                                              style: const TextStyle(
                                                fontSize: 12,
                                                fontWeight: FontWeight.w600,
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 8),
                                        Row(
                                          children: [
                                            const Icon(Icons.place_outlined,
                                                size: 14, color: Colors.black54),
                                            const SizedBox(width: 4),
                                            Expanded(
                                              child: Text(
                                                '${d['city'] ?? ''}${(d['pickup_window'] ?? '').toString().isNotEmpty ? ' · ${d['pickup_window']}' : ''}',
                                                style: const TextStyle(
                                                    fontSize: 12,
                                                    color: Colors.black54),
                                              ),
                                            ),
                                            if (myCode != null)
                                              Chip(
                                                avatar: const Icon(
                                                    Icons.check_circle,
                                                    size: 16,
                                                    color: Color(0xFF0F766E)),
                                                label: Text(
                                                  '${_t('Code', 'Code')}: $myCode',
                                                  style: const TextStyle(
                                                      fontWeight:
                                                          FontWeight.w800),
                                                ),
                                              )
                                            else
                                              FilledButton(
                                                style: FilledButton.styleFrom(
                                                  backgroundColor:
                                                      const Color(0xFF0F766E),
                                                ),
                                                onPressed: remaining > 0
                                                    ? () => _claimDeal(d)
                                                    : null,
                                                child: Text(remaining > 0
                                                    ? _t('Reserve', 'Réserver')
                                                    : _t('Sold out', 'Épuisé')),
                                              ),
                                          ],
                                        ),
                                      ],
                                    ),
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
