import 'dart:io';
import 'dart:typed_data';

/// ESC/POS raw TCP (JetDirect) to a LAN thermal printer.
class NetworkPrinterService {
  NetworkPrinterService._();

  /// Shop-floor ZJ80UEB (fallback when online shop settings omit the host).
  static const String defaultHost = '192.168.10.222';
  static const int defaultPort = 9100;

  static String resolveHost(String? configured) {
    final h = (configured ?? '').trim();
    return h.isEmpty ? defaultHost : h;
  }

  static int resolvePort(int? configured) {
    final p = configured ?? defaultPort;
    return (p < 1 || p > 65535) ? defaultPort : p;
  }

  static Future<void> printBytes(
    List<int> bytes, {
    required String host,
    int port = defaultPort,
    Duration timeout = const Duration(seconds: 12),
  }) async {
    final h = host.trim();
    if (h.isEmpty) {
      throw StateError('Network printer host is empty');
    }
    final socket = await Socket.connect(h, port, timeout: timeout);
    try {
      socket.add(Uint8List.fromList(bytes));
      await socket.flush();
    } finally {
      await socket.close();
    }
  }
}
