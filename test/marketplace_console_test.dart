import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:local_social/features/moderation/presentation/marketplace_console.dart';

void main() {
  for (final lang in ['en', 'fr']) {
    for (final section in ['market', 'gig', 'food']) {
      testWidgets('$section filters and visibility $lang', (tester) async {
        final fr = lang == 'fr';
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = Size(fr ? 320 : 1250, 1600);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);
        final calls = <Map<String, dynamic>>[];

        final data = <String, dynamic>{
          'updated': '12:00',
          'rows': [
            for (final first in [true, false])
              <String, dynamic>{
                'id': first ? 'one' : 'two',
                'name': first ? 'Example' : 'Other',
                'location': 'Évry',
                'status': first ? 'reserved' : 'sold',
                'author_id': first ? 'abc' : 'def',
                'author': first ? 'René' : 'Pierre',
                'price': first ? 15 : 35,
                'intent': first ? 'service_request' : 'service_offer',
                'source': 'native',
                'created': '12:00',
                'enabled': true,
                'revision': 4,
              },
          ],
        };
        await tester.pumpWidget(
          MaterialApp(
            supportedLocales: const [Locale('en'), Locale('fr')],
            locale: Locale(lang),
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            home: Scaffold(
              body: MarketplaceConsole(
                section: section,
                revision: 0,
                fetch: () async => data,
                mutate: (args) async {
                  calls.add(args);
                  data['rows'][0]['enabled'] = args['p_enabled'];
                  data['rows'][0]['revision']++;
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

        await tester.enterText(find.byType(TextField).first, 'rene');
        await tester.pumpAndSettle();
        expect(find.text('Example'), findsOneWidget);
        expect(find.text('Other'), findsNothing);
        await tap(find.byType(Switch));
        await tap(find.text(fr ? 'Masquer l’annonce' : 'Hide listing'));
        expect(calls.single, {
          'p_post': 'one',
          'p_enabled': false,
          'p_revision': 4,
        });
        await tap(find.byType(Switch));
        await tap(find.text(fr ? 'Rétablir l’annonce' : 'Restore listing'));
        expect(calls.last, {
          'p_post': 'one',
          'p_enabled': true,
          'p_revision': 5,
        });
        await tester.enterText(find.byType(TextField).at(1), '25');
        await tester.pumpAndSettle();
        expect(find.text('Example'), findsNothing);
        await tap(find.text(fr ? 'Réinitialiser' : 'Clear filters'));
        await tap(find.widgetWithText(ChoiceChip, fr ? 'Réservé' : 'Reserved'));
        expect(find.text('Other'), findsNothing);
        expect(find.text('Example'), findsOneWidget);
        expect(tester.takeException(), isNull);
      });
    }
  }
}
