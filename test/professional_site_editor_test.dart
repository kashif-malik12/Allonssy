import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:local_social/features/moderation/presentation/professional_site_editor.dart';
import 'package:local_social/features/moderation/presentation/professional_console.dart';

void main() {
  testWidgets(
    'Owner edits website fields without directory or publication controls',
    (tester) async {
      tester.view.physicalSize = const Size(340, 840);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      final row = <String, dynamic>{
        'name': 'Atelier',
        'id': 'a',
        'site': {'test': true, 'slug': 'atelier', 'enabled': true},
      };
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ProfessionalConsole(
              fetch: () async => {
                'rows': [row],
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Edit website'), findsOneWidget);
      expect(find.text('Go live'), findsNothing);
      expect(find.text('Turn off'), findsNothing);
      Map<String, dynamic>? result;
      await tester.pumpWidget(
        MaterialApp(
          home: ProfessionalSiteEditor(
            name: 'Atelier',
            read: () async => {
              'revision': 4,
              'content': {
                'phone': '123',
                'services': [
                  {'name': 'Cut', 'text': ''},
                ],
              },
            },
            write: (revision, updates) async {
              expect(revision, 4);
              result = updates;
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      Future<void> tap(String label) async {
        final f = find.text(label).last;
        await tester.ensureVisible(f);
        await tester.pumpAndSettle();
        await tester.tap(f);
        await tester.pumpAndSettle();
      }

      Future<void> type(String label, String value) async {
        final f = find.ancestor(
          of: find.text(label).last,
          matching: find.byType(TextFormField),
        );
        await tester.ensureVisible(f);
        await tester.pumpAndSettle();
        await tester.enterText(f, value);
        await tester.pumpAndSettle();
      }

      await type('Public email', 'test@example.org');
      await type('Monday', '9-5');
      await tap('Add service');
      await type('Service name', 'Styling');
      await tap('Save website');
      expect(result?['hours'][0], '9-5');
      expect(result?['services'][1]['name'], 'Styling');
      expect(result?['email'], 'test@example.org');
      expect(result!.containsKey('phone'), false);
      expect(tester.takeException(), isNull);
    },
  );
}
