import 'dart:js_interop';

const _key = 'allonssy.home.language';

@JS('localStorage.getItem')
external JSString? _getItem(JSString key);

@JS('localStorage.setItem')
external void _setItem(JSString key, JSString value);

@JS('document.documentElement.lang')
external set _htmlLanguage(JSString value);

String? readLanguage() {
  try {
    final code = _getItem(_key.toJS)?.toDart;
    if (code == 'en' || code == 'fr') {
      _htmlLanguage = code!.toJS;
      return code;
    }
  } catch (_) {
    // The browser may block storage.
  }
  return null;
}

void saveLanguage(String code) {
  _htmlLanguage = code.toJS;
  try {
    _setItem(_key.toJS, code.toJS);
  } catch (_) {
    // Keep using the current in-memory selection.
  }
}
