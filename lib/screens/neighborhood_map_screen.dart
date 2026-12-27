import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class NeighborhoodMapScreen extends StatefulWidget {
  const NeighborhoodMapScreen({super.key, this.initialLayer = 'ALL'});

  final String initialLayer;

  @override
  State<NeighborhoodMapScreen> createState() => _NeighborhoodMapScreenState();
}

class _NeighborhoodMapScreenState extends State<NeighborhoodMapScreen> {
  final _db = Supabase.instance.client;
  final _mapCtrl = MapController();

  static const _cityCenters = <String, LatLng>{
    'Évry-Courcouronnes': LatLng(48.6242, 2.4294),
    'Ris-Orangis': LatLng(48.6531, 2.4150),
    'Grigny': LatLng(48.6567, 2.3853),
  };

  late String _layer;
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _pins = [];
  Map<String, dynamic>? _selected;

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';
  String _t(String en, String fr) => _fr ? fr : en;

  @override
  void initState() {
    super.initState();
    _layer = widget.initialLayer.isEmpty ? 'ALL' : widget.initialLayer;
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final raw = await _db.rpc('get_nearby_map_pins', params: {'p_city': null});
      if (!mounted) return;
      setState(() {
        _pins = List<Map<String, dynamic>>.from(
          (raw as List? ?? []).map((e) => Map<String, dynamic>.from(e as Map)),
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

  (IconData, Color, String) _kindMeta(String kind) {
    switch (kind) {
      case 'restaurant':
        return (Icons.restaurant, Colors.deepOrange, _t('Restaurant', 'Restaurant'));
      case 'business':
        return (Icons.business_center, Colors.indigo, _t('Pro', 'Pro'));
      case 'flash_deal':
        return (Icons.local_offer, Colors.amber.shade800, _t('Flash deal', 'Offre flash'));
      case 'market':
        return (Icons.storefront, const Color(0xFF0F766E), _t('Market', 'Annonce'));
      case 'event':
        return (Icons.event, Colors.purple, _t('Event', 'Événement'));
      case 'alert':
        return (Icons.warning_amber_rounded, Colors.red.shade700, _t('Alert', 'Alerte'));
      default:
        return (Icons.place, Colors.teal, kind);
    }
  }

  List<Map<String, dynamic>> get _visiblePins {
    if (_layer == 'ALL') return _pins;
    return _pins.where((p) => p['kind'] == _layer).toList();
  }

  void _jumpToCity(String name) {
    final pos = _cityCenters[name];
    if (pos == null) return;
    _mapCtrl.move(pos, 14.0);
  }

  @override
  Widget build(BuildContext context) {
    final visible = _visiblePins;
    final markers = <Marker>[];
    for (final p in visible) {
      final lat = (p['lat'] as num?)?.toDouble();
      final lng = (p['lng'] as num?)?.toDouble();
      if (lat == null || lng == null) continue;
      final meta = _kindMeta((p['kind'] ?? '').toString());
      final isSelected = _selected?['ref_id'] == p['ref_id'] &&
          _selected?['kind'] == p['kind'];

      markers.add(
        Marker(
          point: LatLng(lat, lng),
          width: isSelected ? 46 : 36,
          height: isSelected ? 46 : 36,
          child: GestureDetector(
            onTap: () => setState(() => _selected = p),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 150),
              decoration: BoxDecoration(
                color: meta.$2,
                shape: BoxShape.circle,
                border: Border.all(
                  color: Colors.white,
                  width: isSelected ? 3 : 2,
                ),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.25),
                    blurRadius: isSelected ? 8 : 4,
                    offset: const Offset(0, 2),
                  ),
                ],
              ),
              child: Icon(meta.$1,
                  color: Colors.white, size: isSelected ? 22 : 18),
            ),
          ),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(
        title: Text(_t('Around me', 'Autour de moi')),
        actions: [
          IconButton(
            tooltip: _t('Refresh', 'Actualiser'),
            icon: const Icon(Icons.refresh),
            onPressed: _load,
          ),
        ],
      ),
      body: Stack(
        children: [
          FlutterMap(
            mapController: _mapCtrl,
            options: MapOptions(
              initialCenter: const LatLng(48.6380, 2.4150),
              initialZoom: 12.8,
              onTap: (_, _) => setState(() => _selected = null),
            ),
            children: [
              TileLayer(
                urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                userAgentPackageName: 'com.allonssy.app',
              ),
              MarkerLayer(markers: markers),
            ],
          ),
          // Top filter chips + city jump pills
          Positioned(
            top: 10,
            left: 0,
            right: 0,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Row(
                    children: [
                      ('ALL', '${_t('All', 'Tout')} (${_pins.length})'),
                      ('restaurant', _t('Restaurants', 'Restos')),
                      ('business', _t('Pros', 'Pros')),
                      ('flash_deal', _t('Deals', 'Flash')),
                      ('market', _t('Market', 'Marché')),
                      ('event', _t('Events', 'Agenda')),
                      ('alert', _t('Alerts', 'Alertes')),
                    ].map((pair) {
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: FilterChip(
                          backgroundColor: Colors.white.withValues(alpha: 0.94),
                          selectedColor: const Color(0xFF0F766E).withValues(alpha: 0.2),
                          label: Text(pair.$2),
                          selected: _layer == pair.$1,
                          onSelected: (_) => setState(() {
                            _layer = pair.$1;
                            _selected = null;
                          }),
                          showCheckmark: false,
                        ),
                      );
                    }).toList(),
                  ),
                ),
                const SizedBox(height: 6),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Row(
                    children: _cityCenters.keys.map((city) {
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ActionChip(
                          backgroundColor: Colors.white.withValues(alpha: 0.92),
                          avatar: const Icon(Icons.my_location, size: 14),
                          label: Text(city == 'Évry-Courcouronnes' ? 'Évry' : city,
                              style: const TextStyle(fontSize: 12)),
                          visualDensity: VisualDensity.compact,
                          onPressed: () => _jumpToCity(city),
                        ),
                      );
                    }).toList(),
                  ),
                ),
              ],
            ),
          ),
          if (_loading)
            const Center(child: CircularProgressIndicator()),
          if (_error != null)
            Positioned(
              bottom: 20,
              left: 16,
              right: 16,
              child: Card(
                color: Colors.red.shade50,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(_error!),
                ),
              ),
            ),
          if (_selected != null)
            Positioned(
              bottom: 16,
              left: 12,
              right: 12,
              child: _buildPreviewCard(_selected!),
            ),
        ],
      ),
    );
  }

  Widget _buildPreviewCard(Map<String, dynamic> pin) {
    final meta = _kindMeta((pin['kind'] ?? '').toString());
    final sub = [
      (pin['city'] ?? '').toString(),
      (pin['meta'] ?? '').toString(),
    ].where((s) => s.trim().isNotEmpty).join(' · ');

    return Card(
      elevation: 6,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            CircleAvatar(
              backgroundColor: meta.$2,
              foregroundColor: Colors.white,
              child: Icon(meta.$1),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    meta.$3,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: meta.$2,
                    ),
                  ),
                  Text(
                    (pin['title'] ?? '').toString(),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                        fontSize: 15, fontWeight: FontWeight.w800),
                  ),
                  if (sub.isNotEmpty)
                    Text(
                      sub,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style:
                          const TextStyle(fontSize: 12, color: Colors.black54),
                    ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: const Color(0xFF0F766E),
              ),
              onPressed: () {
                final route = (pin['route'] ?? '').toString();
                if (route.isNotEmpty) context.push(route);
              },
              child: Text(_t('Open', 'Ouvrir')),
            ),
          ],
        ),
      ),
    );
  }
}
