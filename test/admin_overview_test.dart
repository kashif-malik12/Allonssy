import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:local_social/features/moderation/presentation/admin_overview.dart';

void main() {
  for (final lang in ['fr', 'en']) {
    testWidgets('Dashboard $lang', (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = Size(lang == 'fr' ? 320 : 1280, 800);
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      int period = 0;
      String filter = '';
      await tester.pumpWidget(
        MaterialApp(
          supportedLocales: const [Locale('fr'), Locale('en')],
          locale: Locale(lang),
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: Scaffold(
            body: AdminOverview(
              openTab: (_) {},
              revision: 0,
              fetch: (days, source, kind) async {
                period = days;
                filter = source;
                return {
                  'profiles': 179,
                  'new_profiles': 0,
                  'posts': 14,
                  'seen': 1,
                  'groups': {'seed_listing': 150, 'pos': 1, 'bot': 4},
                  'sources': {'news': 14},
                  'trend': List.generate(
                    days,
                    (i) => {'day': 'Day $i', 'n': i},
                  ),
                  'recent': [
                    {
                      'label': 'Test',
                      'source': 'news',
                      'kind': 'post',
                      'time': '12:00',
                      'detail': 'Article',
                    },
                  ],
                };
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('179'), findsOneWidget);
      await tester.tap(find.text(lang == 'fr' ? '7 j' : '7d'));
      await tester.pumpAndSettle();
      expect(period, 7);
      final menu = find.text(
        lang == 'fr' ? 'Toutes les sources' : 'All sources',
      );
      await tester.ensureVisible(menu);
      await tester.pumpAndSettle();
      await tester.tap(menu);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Muse').last);
      await tester.pumpAndSettle();
      expect(filter, 'muse');
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    });
  }
}
