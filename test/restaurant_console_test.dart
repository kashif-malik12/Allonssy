import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:local_social/features/moderation/presentation/restaurant_console.dart';

void main() {
  for (final lang in ['en', 'fr']) {
    testWidgets('Restaurant controls $lang', (tester) async {
      final fr = lang == 'fr';
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = Size(fr ? 320 : 1250, 900);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      final calls = <String>[];
      final data = <String, dynamic>{
        'updated': '12:00',
        'website_templates': [
          {'id': 1, 'name': 'Standard #1'},
        ],
        'templates': [
          {'id': 1, 'name': 'Standard #1'},
        ],
        'accounts': [
          {'id': 'one', 'name': 'Example Owner', 'email': 'owner@example.com'},
        ],
        'rows': [
          for (final linked in [true, false])
            <String, dynamic>{
              'id': linked ? 'restaurant' : 'other',
              'name': linked ? 'Royal Food' : 'Other',
              'slug': linked ? 'royalfood' : null,
              'store': linked ? 'store' : null,
              'live': linked ? false : null,
              'sync': false,
              'listed': true,
              'visible': true,
              'website': linked ? true : null,
              'pos': linked ? true : null,
              'enabled': true,
              'city': 'Évry',
              'address': 'Rue Exemple',
              'website_template_id': linked ? 1 : null,
              'template_id': linked ? 1 : null,
              'revision': 0,
              'unclaimed': true,
              'claims': <Map<String, dynamic>>[],
              'products': [
                if (linked)
                  for (final i in [0, 1, 2])
                    <String, dynamic>{
                      'name': 'Product $i',
                      'origin': i == 0 ? 'native' : 'pos',
                      'active': i != 2,
                      'available': true,
                      'price': 3,
                    },
              ],
            },
        ],
      };
      await tester.pumpWidget(
        MaterialApp(
          supportedLocales: const [Locale('en'), Locale('fr')],
          locale: Locale(lang),
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: Scaffold(
            body: RestaurantConsole(
              admin: true,
              fetch: () async => data,
              mutate: (fn, args) async {
                calls.add(fn);
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      Future<void> tap(String s) async {
        final f = find.text(s).first;
        await tester.ensureVisible(f);
        await tester.pumpAndSettle();
        await tester.tap(f);
        await tester.pumpAndSettle();
      }

      expect(find.text(fr ? 'Mode test' : 'Test mode'), findsNWidgets(2));
      expect(find.text(fr ? 'Ouvrir le site' : 'Open website'), findsOneWidget);
      expect(find.text(fr ? 'Ouvrir la caisse' : 'Open POS'), findsOneWidget);
      if (!fr) {
        final rows = data['rows'] as List;
        rows.add({
          ...rows.last as Map<String, dynamic>,
          'id': 'third',
          'name': 'Third',
        });
        await tester.enterText(find.byType(TextField), ' ');
        await tester.pumpAndSettle();
        final positions = [
          for (final name in ['Royal Food', 'Other', 'Third'])
            tester.getTopLeft(find.text(name)),
        ];
        expect(positions.map((p) => p.dy).toSet().length, 1);
        expect(positions.map((p) => p.dx).toSet().length, 3);
        rows.removeLast();
        await tester.enterText(find.byType(TextField), '');
        await tester.pumpAndSettle();
      }
      await tap(fr ? 'Démos des modèles' : 'Template demos');
      final linkLabel = find.textContaining(fr ? 'Démo · ' : 'Demo · ');
      final firstDemo = tester.widget<Text>(linkLabel).data;
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      String? copied;
      messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') copied = call.arguments['text'];
        return null;
      });
      addTearDown(
        () => messenger.setMockMethodCallHandler(SystemChannels.platform, null),
      );
      await tap(fr ? 'Copier le lien caisse' : 'Copy POS link');
      final pos = Uri.parse(copied!);
      final room = Uri.splitQueryString(pos.fragment)['demo']!;
      await tap(fr ? 'Copier le lien client' : 'Copy customer link');
      final guest = Uri.parse(copied!);
      expect(guest.host, 'web-preview.allonssy.com');
      expect(guest.queryParameters['customer'], '1');
      expect(guest.fragment, 'guest=${sha256.convert(utf8.encode(room))}');
      expect(copied, isNot(contains(room)));

      await tap(fr ? 'Nouveaux liens' : 'New link pair');
      expect(tester.widget<Text>(linkLabel).data, isNot(firstDemo));
      expect(find.text(fr ? 'Démo site' : 'Website demo'), findsOneWidget);
      expect(find.text(fr ? 'Démo caisse' : 'POS demo'), findsOneWidget);
      await tap(fr ? 'Fermer' : 'Close');
      await tap(fr ? 'Créer un site' : 'Create website');
      await tap('Restaurant');
      await tester.tap(find.text('Other').last);
      await tester.pumpAndSettle();
      await tester.tap(
        find
            .widgetWithText(
              FilledButton,
              fr ? 'Créer un site test' : 'Create test website',
            )
            .last,
      );
      await tester.pumpAndSettle();
      expect(calls, ['admin_setup_website']);
      calls.clear();
      await tap(fr ? 'Créer une caisse' : 'Create POS');
      await tap('Restaurant');
      await tester.tap(find.text('Other').last);
      await tester.pumpAndSettle();
      await tester.tap(
        find
            .widgetWithText(
              FilledButton,
              fr ? 'Créer la caisse' : 'Create test POS',
            )
            .last,
      );
      await tester.pumpAndSettle();
      expect(calls, ['admin_setup_pos']);
      calls.clear();
      await tester.enterText(find.byType(TextField), 'royalfood');
      await tester.pumpAndSettle();
      expect(find.text('Royal Food'), findsOneWidget);
      expect(find.text('Other'), findsNothing);
      await tap(fr ? 'Caisse seule' : 'POS only');
      expect(find.text('Product 2'), findsOneWidget);
      expect(find.text('Product 1'), findsNothing);
      await tap(fr ? 'Fermer' : 'Close');
      await tap(fr ? 'Propriétaire et réglages' : 'Ownership & settings');
      final assignWeb = fr
          ? 'Attribuer le modèle du site'
          : 'Assign website template';
      await tap(assignWeb);
      await tester.tap(find.widgetWithText(FilledButton, assignWeb).last);
      await tester.pumpAndSettle();
      expect(calls, ['admin_assign_website_template']);
      calls.clear();
      await tap(fr ? 'Publier le site' : 'Go live · Website');
      await tap(fr ? 'Annuler' : 'Cancel');
      await tap(fr ? 'Activer la caisse réelle' : 'Go live · POS');
      await tap(fr ? 'Annuler' : 'Cancel');
      expect(calls, isEmpty);
      await tap(fr ? 'Attribuer un propriétaire' : 'Assign owner');
      await tap('Example Owner');
      await tap(fr ? 'Confirmer l’attribution' : 'Confirm assignment');
      expect(calls, ['admin_assign_restaurant']);
      await tester.drag(find.byType(ListView).first, const Offset(0, 2000));
      await tester.pumpAndSettle();
      await tap(fr ? 'Attribués' : 'Assigned');
      expect(find.text('Royal Food'), findsNothing);
      await tap(fr ? 'Réinitialiser' : 'Clear filters');
      expect(find.text('Royal Food'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    });
  }
}
