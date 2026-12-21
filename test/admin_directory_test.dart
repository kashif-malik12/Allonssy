import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:local_social/features/moderation/presentation/admin_directory.dart';

void main() {
  for (final view in ['registrations', 'restaurants', 'professionals']) {
    for (final lang in ['en', 'fr']) {
      testWidgets('$view $lang', (tester) async {
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = Size(lang == 'fr' ? 320 : 1280, 950);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);
        final business = view != 'registrations';
        final requests = <String>[];
        await tester.pumpWidget(
          MaterialApp(
            supportedLocales: const [Locale('fr'), Locale('en')],
            locale: Locale(lang),
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            home: Scaffold(
              body: AdminDirectory(
                view: view,
                revision: 0,
                fetch: (v) async {
                  requests.add(v);
                  return {
                    'counts': {'registrations': 2, 'bots': 4},
                    'updated': '2026-12-18 20:00:00',
                    'rows': [
                      for (final n in [2, 1])
                        <String, dynamic>{
                          'id': '$n',
                          'name': 'Example $n',
                          'category': 'home_trades',
                          'email': 'contact$n@example.org',
                          'cohort': business ? 'seed' : v,
                          'registered': '2026-12-0$n 18:20',
                          'login': n == 1 ? null : '2026-12-03 10:34',
                          'onboarding': 'missing',
                          'has_profile': false,
                          'provider': 'google',
                          'total': n == 1 ? 0 : 3,
                          'unclaimed': business,
                          'actions': [
                            if (n == 2)
                              <String, dynamic>{
                                'kind': 'posts',
                                'date': '2026-12-04 10:34',
                                'count': 3,
                              },
                          ],
                        },
                    ],
                  };
                },
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(requests, [view]);
        await tester.enterText(find.byType(TextField), 'example 2');
        await tester.pumpAndSettle();
        expect(find.text('Example 1'), findsNothing);
        final row = find.text('Example 2');
        await tester.ensureVisible(row);
        await tester.pumpAndSettle();
        await tester.tap(row);
        await tester.pumpAndSettle();
        expect(find.textContaining('× 3'), findsOneWidget);
        expect(find.textContaining('2026-12-04'), findsOneWidget);
        await tester.pump(const Duration(seconds: 60));
        await tester.pumpAndSettle();
        expect(requests.length, 2);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
      });
    }
  }
}
