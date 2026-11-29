import 'package:shared_preferences/shared_preferences.dart';

import '../constants/app_constants.dart';

/// Tracks last local activity so a short background / relaunch does not
/// force an immediate password prompt. Explicit logout / clear-data still wipes.
class AuthSessionStore {
  AuthSessionStore._();

  static const _lastActiveKey = 'auth_last_active_ms';

  static Duration get gracePeriod =>
      Duration(minutes: AppConstants.sessionGraceMinutes);

  static Future<void> markActive() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_lastActiveKey, DateTime.now().millisecondsSinceEpoch);
  }

  static Future<DateTime?> lastActiveAt() async {
    final prefs = await SharedPreferences.getInstance();
    final ms = prefs.getInt(_lastActiveKey);
    if (ms == null || ms <= 0) return null;
    return DateTime.fromMillisecondsSinceEpoch(ms);
  }

  static Future<bool> isWithinGrace() async {
    final at = await lastActiveAt();
    if (at == null) return false;
    return DateTime.now().difference(at) <= gracePeriod;
  }

  static Future<void> clear() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_lastActiveKey);
  }
}
