import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../../../services/media_compression_service.dart';

typedef SiteData = Map<String, dynamic>;

class ProfessionalSiteEditor extends StatefulWidget {
  const ProfessionalSiteEditor({
    super.key,
    required this.name,
    required this.read,
    required this.write,
    this.demo = false,
  });
  final bool demo;
  final String name;
  final Future<SiteData> Function() read;
  final Future<void> Function(int revision, SiteData updates) write;
  @override
  State<ProfessionalSiteEditor> createState() => _ProfessionalSiteEditorState();
}

class _ProfessionalSiteEditorState extends State<ProfessionalSiteEditor> {
  final form = GlobalKey<FormState>();
  final fields = <String, String>{};
  final services = <SiteData>[];
  final photos = <Uint8List>[];
  final hours = List.filled(7, '');
  Uint8List? logo;
  int templateId = 1;
  bool announcementActive = false;
  SiteData? original;
  bool loading = true, dirty = false, busy = false;
  String? error;
  bool get fr => Localizations.localeOf(context).languageCode == 'fr';
  String t(String en, String french) => fr ? french : en;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    try {
      final data = await widget.read();
      if (!mounted) return;
      final values = data['content'] as SiteData;
      for (final key in [
        if (widget.demo) 'name',
        if (!widget.demo) ...['tagline', 'announcement'],
        'description',
        'phone',
        'email',
        'address',
        'zip',
        'city',
      ]) {
        fields[key] = (values[key] ?? '').toString();
      }
      templateId = int.tryParse('${data['template_id'] ?? values['template_id'] ?? 1}') ?? 1;
      announcementActive = values['announcement_active'] == true;
      for (final s in values['services'] ?? []) {
        services.add({'name': s['name'] ?? '', 'text': s['text'] ?? ''});
      }
      if (values['hours'] != null) {
        hours.setAll(0, List<String>.from(values['hours']));
      }
      if (values['logo'] != null) logo = base64Decode(values['logo']);
      for (final x in values['photos'] ?? []) {
        photos.add(base64Decode(x));
      }
      original = data;
    } catch (_) {
      if (!mounted) return;
      original = null;
    }
    setState(() => loading = false);
  }

  Future<void> pick(bool brand) async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final size = brand ? 500.0 : 1280.0;
      final file = await ImagePicker().pickImage(
        source: ImageSource.gallery,
        maxWidth: size,
        maxHeight: size,
        imageQuality: 80,
        requestFullMetadata: false,
      );
      if (file == null) return;
      var bytes = await file.readAsBytes();
      bool supported() =>
          bytes.length > 12 &&
          ((bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255) ||
              (bytes[0] == 137 &&
                  bytes[1] == 80 &&
                  bytes[2] == 78 &&
                  bytes[3] == 71));
      if (!supported() || bytes.length > 350000) {
        bytes = (await MediaCompressionService.compressImage(
          file,
          quality: 58,
        )).bytes;
      }
      if (!supported() || bytes.length > 350000) throw const FormatException();
      if (!mounted) return;
      dirty = true;
      if (brand) {
        logo = bytes;
      } else {
        photos.add(bytes);
      }
    } catch (_) {
      if (mounted) {
        error = t(
          'Choose a smaller JPG or PNG. The optimized file must be under 350 KB.',
          'Choisissez un JPG ou PNG plus petit. Limite après optimisation de 350 Ko.',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<bool> discard() async {
    if (busy) return false;
    if (!dirty) return true;
    return await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text(
              t('Discard changes?', 'Abandonner les modifications ?'),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: Text(t('Keep editing', 'Continuer')),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: Text(t('Discard', 'Abandonner')),
              ),
            ],
          ),
        ) ??
        false;
  }

  Future<void> save() async {
    if (!form.currentState!.validate()) return;
    final updates = <MapEntry<String, dynamic>>[];
    final before = original!['content'] as SiteData;
    void add(String key, dynamic value, dynamic fallback) {
      if (jsonEncode(value) != jsonEncode(before[key] ?? fallback)) {
        updates.add(MapEntry(key, value));
      }
    }

    for (final e in fields.entries) {
      add(e.key, e.value.trim(), '');
    }
    if (!widget.demo) {
      final beforeTpl = int.tryParse('${original!['template_id'] ?? before['template_id'] ?? 1}') ?? 1;
      if (templateId != beforeTpl) {
        updates.add(MapEntry('template_id', templateId));
      }
      add('announcement_active', announcementActive, false);
    }
    add('hours', hours.map((h) => h.trim()).toList(), List.filled(7, ''));
    add('logo', logo == null ? null : base64Encode(logo!), null);
    add('photos', photos.map(base64Encode).toList(), []);
    final items = services
        .map(
          (s) => {
            'name': s['name'].toString().trim(),
            'text': s['text'].toString().trim(),
          },
        )
        .toList();
    final prior = [
      for (final s in before['services'] ?? [])
        {'name': s['name'] ?? '', 'text': s['text'] ?? ''},
    ];
    if (jsonEncode(items) != jsonEncode(prior)) {
      updates.add(MapEntry('services', items));
    }
    if (updates.isEmpty) {
      Navigator.pop(context, false);
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.write(original!['revision'], Map.fromEntries(updates));
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        busy = false;
        error = e.toString().contains('Stale website')
            ? t(
                'Someone changed the website. Reopen it before saving.',
                'Le site a changé. Rouvrez l’éditeur avant d’enregistrer.',
              )
            : t(
                'Save failed. Check your connection and the field lengths, then retry.',
                'Échec. Vérifiez la connexion et la longueur des champs puis réessayez.',
              );
      });
    }
  }

  Widget field(
    String label,
    String value,
    ValueChanged<String> change, {
    int lines = 1,
    int max = 120,
    String? hint,
    Key? key,
    bool requiredName = false,
    bool email = false,
  }) => Padding(
    padding: const EdgeInsets.only(top: 12),
    child: TextFormField(
      key: key,
      initialValue: value,
      minLines: lines,
      maxLines: lines == 1 ? 1 : 6,
      maxLength: max,
      keyboardType: email ? TextInputType.emailAddress : null,
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        border: const OutlineInputBorder(),
        counterText: '',
      ),
      validator: (v) {
        final s = (v ?? '').trim();
        if (requiredName && s.isEmpty) {
          return t('Enter a service name', 'Indiquez le service');
        }
        if (email &&
            s.isNotEmpty &&
            !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(s)) {
          return t('Invalid email', 'Adresse e-mail invalide');
        }
        return null;
      },
      onChanged: (v) {
        dirty = true;
        change(v);
      },
    ),
  );
  Widget contact(String key, String label, {int max = 120, int lines = 1}) =>
      field(
        label,
        fields[key]!,
        (v) => fields[key] = v,
        lines: lines,
        max: max,
        email: key == 'email',
      );
  Widget group(String title, List<Widget> children) => Card(
    margin: const EdgeInsets.only(bottom: 16),
    elevation: 0,
    child: Padding(
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          ...children,
        ],
      ),
    ),
  );
  void change(VoidCallback fn) => setState(() {
    dirty = true;
    fn();
  });
  Widget image(Uint8List bytes, bool brand) => SizedBox(
    width: 114,
    height: 106,
    child: Stack(
      fit: StackFit.expand,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(12),
          child: Image.memory(
            bytes,
            fit: brand ? BoxFit.contain : BoxFit.cover,
          ),
        ),
        Positioned(
          right: 0,
          top: 0,
          child: IconButton.filled(
            tooltip: t('Remove', 'Retirer'),
            onPressed: () => change(() {
              if (brand) {
                logo = null;
              } else {
                photos.remove(bytes);
              }
            }),
            icon: const Icon(Icons.close, size: 18),
          ),
        ),
      ],
    ),
  );
  Widget body() {
    final days = fr
        ? [
            'Lundi',
            'Mardi',
            'Mercredi',
            'Jeudi',
            'Vendredi',
            'Samedi',
            'Dimanche',
          ]
        : [
            'Monday',
            'Tuesday',
            'Wednesday',
            'Thursday',
            'Friday',
            'Saturday',
            'Sunday',
          ];
    return SingleChildScrollView(
      padding: const EdgeInsets.all(14),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: Form(
            key: form,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  widget.name,
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                const SizedBox(height: 6),
                Text(
                  widget.demo
                      ? t(
                          'Saved changes are public on this demo until reset. Use sample details and photos only.',
                          'Les modifications sont publiques sur cette démo jusqu’à sa réinitialisation. Utilisez des données et photos fictives.',
                        )
                      : t(
                          'Website only. Saved changes appear immediately on the live or private site.',
                          'Site uniquement. Les modifications enregistrées apparaissent immédiatement sur le site en ligne ou privé.',
                        ),
                ),
                const SizedBox(height: 18),
                if (widget.demo)
                  contact(
                    'name',
                    t('Demo business name', 'Nom de l’entreprise fictive'),
                  ),
                if (!widget.demo) ...[
                  group(t('Design & Theme', 'Design & Thème'), [
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final d in const [
                          (1, 'Editorial Classic'),
                          (2, 'Modern Slate'),
                          (3, 'Botanical Light'),
                          (4, 'Bold Studio'),
                        ])
                          ChoiceChip(
                            label: Text(d.$2),
                            selected: templateId == d.$1,
                            onSelected: (_) => change(() => templateId = d.$1),
                          ),
                      ],
                    ),
                  ]),
                  group(t('Marketing & Banner', 'Marketing & Bandeau'), [
                    field(
                      t('Hero tagline', 'Accroche (sous-titre)'),
                      fields['tagline'] ?? '',
                      (v) => fields['tagline'] = v,
                      max: 220,
                    ),
                    SwitchListTile.adaptive(
                      contentPadding: EdgeInsets.zero,
                      title: Text(t('Show announcement banner', 'Afficher le bandeau d’annonce')),
                      value: announcementActive,
                      onChanged: (v) => change(() => announcementActive = v),
                    ),
                    field(
                      t('Announcement text', 'Texte du bandeau'),
                      fields['announcement'] ?? '',
                      (v) => fields['announcement'] = v,
                      max: 220,
                    ),
                  ]),
                ],
                group(t('Logo & work photos', 'Logo et réalisations'), [
                  if (logo != null)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: image(logo!, true),
                    ),
                  OutlinedButton.icon(
                    onPressed: () => pick(true),
                    icon: const Icon(Icons.image_outlined),
                    label: Text(
                      logo == null
                          ? t('Add logo', 'Ajouter le logo')
                          : t('Replace logo', 'Changer le logo'),
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (photos.isNotEmpty)
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [for (final p in photos) image(p, false)],
                    ),
                  OutlinedButton.icon(
                    onPressed: photos.length < 6 ? () => pick(false) : null,
                    icon: const Icon(Icons.add_photo_alternate_outlined),
                    label: Text(
                      "${t('Add work photo', 'Ajouter une photo')} (${photos.length}/6)",
                    ),
                  ),
                  Text(
                    t(
                      'JPG or PNG. Use photos you have permission to publish.',
                      'JPG ou PNG. Utilisez des photos autorisées à la publication.',
                    ),
                  ),
                ]),
                group(t('About & contact', 'Présentation et contact'), [
                  contact(
                    'description',
                    t('About the business', 'Présentation'),
                    lines: 3,
                    max: 2000,
                  ),
                  contact(
                    'phone',
                    t('Public phone', 'Téléphone public'),
                    max: 50,
                  ),
                  contact(
                    'email',
                    t('Public email', 'E-mail public'),
                    max: 254,
                  ),
                  contact('address', t('Street address', 'Adresse'), max: 250),
                  contact('zip', t('Postal code', 'Code postal'), max: 20),
                  contact('city', t('City', 'Ville')),
                ]),
                group(t('Services', 'Prestations'), [
                  Text(
                    t(
                      'Editing this list replaces the service offers shown on the website.',
                      'Modifier cette liste remplace les offres affichées sur le site.',
                    ),
                  ),
                  for (final s in services)
                    Column(
                      key: ObjectKey(s),
                      children: [
                        field(
                          t('Service name', 'Nom de la prestation'),
                          s['name'],
                          (v) => s['name'] = v,
                          requiredName: true,
                          max: 150,
                        ),
                        field(
                          t('Description', 'Description'),
                          s['text'],
                          (v) => s['text'] = v,
                          lines: 2,
                          max: 1500,
                        ),
                        Align(
                          alignment: Alignment.centerRight,
                          child: TextButton.icon(
                            onPressed: () => change(() => services.remove(s)),
                            icon: const Icon(Icons.delete_outline),
                            label: Text(t('Remove', 'Retirer')),
                          ),
                        ),
                      ],
                    ),
                  OutlinedButton.icon(
                    onPressed: services.length < 30
                        ? () => change(
                            () => services.add({'name': '', 'text': ''}),
                          )
                        : null,
                    icon: const Icon(Icons.add),
                    label: Text(t('Add service', 'Ajouter une prestation')),
                  ),
                ]),
                group(t('Opening hours', 'Horaires'), [
                  Text(
                    t(
                      'Leave days blank to hide them, or enter Closed, By appointment or split hours.',
                      'Laissez vide pour masquer un jour, ou indiquez Fermé, Sur rendez-vous ou plusieurs créneaux.',
                    ),
                  ),
                  for (var i = 0; i < 7; i++)
                    field(
                      days[i],
                      hours[i],
                      (v) => hours[i] = v,
                      hint: '09:00–12:00, 14:00–18:00',
                      max: 100,
                    ),
                ]),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: false,
    onPopInvokedWithResult: (popped, result) async {
      if (!popped && await discard() && mounted) {
        Navigator.pop(this.context, false);
      }
    },
    child: Scaffold(
      appBar: AppBar(
        title: Text(
          widget.demo
              ? t('Edit demo', 'Modifier la démo')
              : t('Edit website', 'Modifier le site'),
        ),
      ),
      body: loading
          ? const Center(child: CircularProgressIndicator())
          : original == null
          ? Center(
              child: Text(
                t(
                  'Unable to load website. Reopen to retry.',
                  'Chargement impossible. Rouvrez le site.',
                ),
              ),
            )
          : AbsorbPointer(absorbing: busy, child: body()),
      bottomNavigationBar: original == null
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 6, 16, 10),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (busy) const LinearProgressIndicator(),
                    if (error != null)
                      Text(
                        error!,
                        style: TextStyle(
                          color: Theme.of(context).colorScheme.error,
                        ),
                      ),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        onPressed: busy ? null : save,
                        child: Text(
                          widget.demo
                              ? t('Save demo', 'Enregistrer la démo')
                              : t('Save website', 'Enregistrer le site'),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
    ),
  );
}
