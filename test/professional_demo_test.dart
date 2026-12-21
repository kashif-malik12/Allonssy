import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:local_social/features/moderation/presentation/professional_console.dart';
import 'package:local_social/features/moderation/presentation/professional_site_editor.dart';

void main() {
  testWidgets('Only admins see demo management and can choose a profession', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    for (final admin in [false, true]) {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ProfessionalConsole(
              key: ValueKey(admin),
              admin: admin,
              fetch: () async => {'rows': []},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Demo'), admin ? findsOneWidget : findsNothing);
    }
    await tester.tap(find.text('Demo'));
    await tester.pumpAndSettle();
    for (final label in ['Open demo', 'Edit demo', 'Reset demo']) {
      expect(find.text(label), findsOneWidget);
    }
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
    Future<void> copy(String category) async {
      final button = find.text('Copy customer link');
      await tester.ensureVisible(button);
      await tester.pumpAndSettle();
      await tester.tap(button);
      await tester.pumpAndSettle();
      expect(
        copied,
        'https://pro-preview.allonssy.com/?demo=$category&lang=en',
      );
    }

    await copy('home_trades');
    final picker = find.byType(DropdownButtonFormField<String>);
    await tester.ensureVisible(picker);
    await tester.pumpAndSettle();
    await tester.tap(picker);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Health & Medical').last);
    await tester.pumpAndSettle();
    await copy('health_medical');
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
  });
  testWidgets('Demo editor saves only changed fields', (tester) async {
    Map<String, dynamic>? result;
    await tester.pumpWidget(
      MaterialApp(
        home: ProfessionalSiteEditor(
          demo: true,
          name: 'Home trades',
          read: () async => {
            'revision': 3,
            'content': {'name': 'Sample'},
          },
          write: (v, edits) async {
            expect(v, 3);
            result = edits;
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).first, 'Sample 2');
    await tester.tap(find.text('Save demo'));
    await tester.pumpAndSettle();
    expect(result, {'name': 'Sample 2'});
  });
}
