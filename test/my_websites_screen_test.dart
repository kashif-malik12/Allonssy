import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:local_social/features/profile/presentation/my_websites_screen.dart';

void main() {
  testWidgets('renders assigned restaurant and professional websites with actions', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('en'),
        home: MyWebsitesScreen(
          fetch: () async => [
            {
              'kind': 'restaurant',
              'name': 'Royal Food',
              'slug': 'royalfood',
              'enabled': true,
              'is_test': false,
              'template_name': 'Noir & Or',
              'live_url': 'https://royalfood.allonssy.com/',
              'admin_url': 'https://royalfood.allonssy.com/admin',
              'marketing_url': 'https://royalfood.allonssy.com/admin?tab=marketing',
              'pos_url': 'https://royalfood.allonssy.com/pos',
              'has_pos': true,
            },
            {
              'kind': 'professional',
              'name': 'Atelier Orme',
              'slug': 'pro-orme',
              'enabled': true,
              'is_test': true,
              'template_name': 'Modern Slate',
              'live_url': 'https://pro-orme.allonssy.com/',
              'admin_url': 'https://pro-orme.allonssy.com/admin',
              'marketing_url': 'https://pro-orme.allonssy.com/admin?tab=marketing',
              'pos_url': null,
              'has_pos': false,
            },
          ],
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Royal Food'), findsOneWidget);
    expect(find.text('Atelier Orme'), findsOneWidget);
    expect(find.text('Design · Noir & Or'), findsOneWidget);
    expect(find.text('Design · Modern Slate'), findsOneWidget);
    expect(find.text('Admin & Design'), findsNWidgets(2));
    expect(find.text('Marketing'), findsNWidgets(2));
    expect(find.text('POS'), findsOneWidget);
  });
}
