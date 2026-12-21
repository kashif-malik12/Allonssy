import 'dart:ui';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'app_language.dart';
import 'browser_language.dart'
    if (dart.library.js_interop) 'browser_language_web.dart'
    as browser;

class AppLocaleController extends StateNotifier<Locale> {
  AppLocaleController() : super(Locale(browser.readLanguage() ?? 'fr'));

  AppLanguage get language => AppLanguage.fromCode(state.languageCode);
  int _revision = 0;

  AppLanguage preferredLanguage(String? profileCode) =>
      AppLanguage.fromCode(browser.readLanguage() ?? profileCode);

  Future<void> refreshFromProfile() async {
    final revision = ++_revision;
    final user = Supabase.instance.client.auth.currentUser;
    final chosen = browser.readLanguage();
    if (chosen != null || user == null) {
      state = Locale(chosen ?? 'fr');
      return;
    }
    try {
      final profile = await Supabase.instance.client
          .from('profiles')
          .select('app_language')
          .eq('id', user.id)
          .maybeSingle();
      if (mounted && revision == _revision) {
        state = Locale(
          preferredLanguage(profile?['app_language']?.toString()).code,
        );
      }
    } catch (_) {
      // Keep the current language when the profile cannot be loaded.
    }
  }

  void setLanguage(AppLanguage language) {
    _revision++;
    browser.saveLanguage(language.code);
    state = Locale(language.code);
  }

  void reset() {
    _revision++;
    state = Locale(browser.readLanguage() ?? 'fr');
  }
}

final appLocaleProvider = StateNotifierProvider<AppLocaleController, Locale>((
  ref,
) {
  return AppLocaleController();
});
