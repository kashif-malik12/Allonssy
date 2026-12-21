import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:local_social/features/moderation/presentation/professional_console.dart';

void main() {
  testWidgets(
    'Professional website controls start private and publish independently',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1000, 1700);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      final row = <String, dynamic>{
        'id': 'p',
        'name': 'Atelier Demo',
        'category': 'home_trades',
        'listed': false,
        'revision': 0,
      };
      final actions = <String>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ProfessionalConsole(
              admin: true,
              fetch: () async => {
                'rows': [row],
              },
              mutate: (fn, args) async {
                expect(fn, 'admin_professional_site');
                expect(args['p_revision'], actions.length);
                actions.add(args['p_action']);
                row['revision'] = actions.length;
                if (actions.last == 'create') {
                  expect(args['p_template'], 1);
                  expect(args['p_slug'], 'atelierdemo');
                  row['site'] = {
                    'enabled': true,
                    'test': true,
                    'slug': 'atelierdemo',
                    'code': 'SAMPLE',
                  };
                } else if (actions.last == 'live') {
                  row['site']['test'] = false;
                } else if (actions.last == 'off') {
                  row['site']['enabled'] = false;
                }
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      Future<void> tap(String title) async {
        final f = find.text(title).last;
        await tester.ensureVisible(f);
        await tester.pumpAndSettle();
        await tester.tap(f);
        await tester.pumpAndSettle();
      }

      await tap('Create website');
      await tap('Create private site');
      expect(find.text('Private test'), findsOneWidget);
      expect(find.textContaining('SAMPLE'), findsOneWidget);
      await tap('Go live');
      await tap('Go live');
      expect(find.text('Live'), findsOneWidget);
      expect(find.textContaining('SAMPLE'), findsNothing);
      await tap('Turn off');
      await tap('Turn off');
      expect(find.text('Turn on'), findsOneWidget);
      expect(actions, ['create', 'live', 'off']);
      expect(row['listed'], false);
      await tester.pumpWidget(const SizedBox());
    },
  );
}
