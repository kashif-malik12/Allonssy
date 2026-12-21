import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:local_social/features/moderation/presentation/professional_console.dart';

void main() {
  for (final lang in ['en', 'fr']) {
    testWidgets('Professional filters, visibility and claims $lang', (
      tester,
    ) async {
      final fr = lang == 'fr';
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = Size(fr ? 320 : 1250, 940);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      final calls = <Map<String, dynamic>>[];
      final data = <String, dynamic>{
        'updated': '12:00',
        'accounts': [
          {'id': 'one', 'name': 'Example Owner', 'email': 'owner@example.com'},
        ],
        'rows': [
          for (final first in [true, false])
            <String, dynamic>{
              'id': first ? 'trade' : 'other',
              'name': first ? 'Évry Atelier' : 'Other',
              'city': first ? 'Évry' : 'Grigny',
              'category': first ? 'home_trades' : 'health_medical',
              'specialty': first ? 'plumbers' : 'doctors',
              'description': first
                  ? 'Réparation de chaudières'
                  : 'Medical practice',
              'listed': first,
              'revision': 4,
              'unclaimed': first,
              'owner_id': first ? null : 'two',
              'claims': [
                if (first)
                  <String, dynamic>{
                    'id': 'claim',
                    'user': 'one',
                    'name': 'Requester',
                    'email': 'owner@example.com',
                    'proof': 'Test details',
                  },
              ],
              'services': [
                if (first)
                  <String, dynamic>{
                    'name': 'Boiler repair',
                    'price': 40,
                    'status': 'available',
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
            body: ProfessionalConsole(
              admin: true,
              fetch: () async => data,
              mutate: (fn, args) async {
                calls.add({...args, 'fn': fn});
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      Future<void> tap(Finder f) async {
        await tester.ensureVisible(f);
        await tester.pumpAndSettle();
        await tester.tap(f);
        await tester.pumpAndSettle();
      }

      await tap(find.text(fr ? 'Toutes les villes' : 'All towns').first);
      await tester.tap(find.text('Grigny').last);
      await tester.pumpAndSettle();
      expect(find.text('Other'), findsOneWidget);
      expect(find.text('Évry Atelier'), findsNothing);
      await tap(find.text(fr ? 'Réinitialiser' : 'Clear filters'));
      await tester.enterText(find.byType(TextField), 'chaudieres');
      await tester.pumpAndSettle();
      expect(find.text('Évry Atelier'), findsOneWidget);
      expect(find.text('Other'), findsNothing);
      await tap(find.byType(Switch).first);
      await tap(find.text(fr ? 'Annuler' : 'Cancel').last);
      expect(calls, isEmpty);
      await tap(find.byType(Switch).first);
      await tap(find.text(fr ? 'Masquer la fiche' : 'Hide listing').last);
      expect(calls.single['p_listed'], false);
      expect(calls.single['p_profile'], 'trade');
      expect(calls.single['p_revision'], 4);
      await tap(
        find.text(fr ? 'Offres de services · 1' : 'Service offers · 1'),
      );
      expect(find.textContaining('Boiler repair'), findsOneWidget);
      await tap(
        find.text(fr ? 'Propriétaire et demandes' : 'Ownership & claims'),
      );
      expect(find.textContaining('Test details'), findsOneWidget);
      await tap(find.text(fr ? 'Vérifier et attribuer' : 'Review and assign'));
      await tap(find.text('Example Owner').last);
      await tap(
        find.text(fr ? 'Confirmer l’attribution' : 'Confirm assignment').last,
      );
      expect(calls.last['p_user'], 'one');
      expect(calls.last['p_claim'], 'claim');
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    });
  }
  testWidgets('Professional owner cannot see admin controls', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ProfessionalConsole(
            fetch: () async => {
              'rows': [
                {'id': 'a', 'name': 'Example', 'listed': true, 'revision': 0},
              ],
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(Switch), findsNothing);
    expect(find.text('Ownership & claims'), findsNothing);
    await tester.tap(find.text('Service offers · 0'));
    await tester.pumpAndSettle();
    expect(find.text('Edit service description'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });
}
