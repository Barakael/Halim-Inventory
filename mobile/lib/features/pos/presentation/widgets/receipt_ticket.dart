import 'dart:typed_data';

import 'package:esc_pos_utils_plus/esc_pos_utils_plus.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:pos_printer_helper/pos_printer_helper.dart';

import 'receipt_content.dart';

/// Thermal ticket aligned with admin dashboard HTML receipt
/// (`renderSaleReceiptHtml` — Swahili 80mm layout).
class ReceiptTicket {
  ReceiptTicket._();

  static const _roll58 = PdfPageFormat(
    58 * PdfPageFormat.mm,
    double.infinity,
    marginLeft: 2.5 * PdfPageFormat.mm,
    marginRight: 2.5 * PdfPageFormat.mm,
    marginTop: 3 * PdfPageFormat.mm,
    marginBottom: 8 * PdfPageFormat.mm,
  );

  static const _roll80 = PdfPageFormat(
    80 * PdfPageFormat.mm,
    double.infinity,
    marginLeft: 3 * PdfPageFormat.mm,
    marginRight: 4 * PdfPageFormat.mm,
    marginTop: 2 * PdfPageFormat.mm,
    marginBottom: 6 * PdfPageFormat.mm,
  );

  static Future<Uint8List> buildPdf(
    ReceiptContent c, {
    int paperMm = 80,
  }) async {
    final doc = pw.Document();
    const ink = PdfColors.black;

    pw.TextStyle body([double size = 10]) => pw.TextStyle(
          fontSize: size,
          color: ink,
          fontWeight: pw.FontWeight.bold,
          lineSpacing: 1.15,
        );
    pw.TextStyle heavy([double size = 12]) => pw.TextStyle(
          fontSize: size,
          fontWeight: pw.FontWeight.bold,
          color: ink,
          lineSpacing: 1.1,
        );

    pw.Widget rule({bool heavyLine = false}) => pw.Container(
          margin: const pw.EdgeInsets.symmetric(vertical: 3),
          height: heavyLine ? 1.6 : 0.9,
          color: ink,
        );

    pw.Widget kv(String label, String value) => pw.Padding(
          padding: const pw.EdgeInsets.only(bottom: 1),
          child: pw.Row(
            children: [
              pw.Text('$label:', style: body(10)),
              pw.SizedBox(width: 6),
              pw.Expanded(
                child: pw.Text(
                  value,
                  textAlign: pw.TextAlign.right,
                  style: heavy(10),
                ),
              ),
            ],
          ),
        );

    pw.Widget centered(String text, pw.TextStyle style) => pw.Align(
          alignment: pw.Alignment.center,
          child: pw.Text(text, textAlign: pw.TextAlign.center, style: style),
        );

    final format = paperMm == 80 ? _roll80 : _roll58;

    doc.addPage(
      pw.Page(
        pageFormat: format,
        build: (_) => pw.Column(
          crossAxisAlignment: pw.CrossAxisAlignment.stretch,
          children: [
            if (c.shopName.isNotEmpty) centered(c.shopName, heavy(14)),
            ...c.letterhead.map((line) => centered(line, body(10))),
            ...c.shopFacts.map(
              (row) => centered('${row.label}: ${row.value}', body(10)),
            ),
            rule(heavyLine: true),
            centered('RISITI', heavy(11)),
            rule(heavyLine: true),
            ...c.identifiers.map((row) => kv(row.label, row.value)),
            if (c.cashierName.isNotEmpty) kv('Muuzaji', c.cashierName),
            rule(),
            centered('Bidhaa Zilizonunuliwa', heavy(10)),
            rule(),
            if (c.items.isEmpty)
              centered('Hakuna bidhaa', body(10))
            else
              ...c.items.map(
                (item) => pw.Padding(
                  padding: const pw.EdgeInsets.only(bottom: 4),
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Text(item.name, style: heavy(11)),
                      pw.Row(
                        children: [
                          pw.Expanded(
                            child: pw.Text(
                              '${item.qty} x ${item.unitPrice}',
                              style: body(10),
                            ),
                          ),
                          pw.Text(item.amount, style: heavy(10)),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            rule(),
            ...c.totals.map((row) => kv(row.label, row.value)),
            rule(heavyLine: true),
            centered('Jumla ya Kulipa', body(10)),
            centered(c.grandTotal, heavy(16)),
            rule(heavyLine: true),
            if (c.isCredit && c.creditBalance.isNotEmpty)
              kv('Mkopo Baki', c.creditBalance),
            centered('Njia ya Malipo:', body(10)),
            centered(c.paymentMethodLabel, heavy(12)),
            if (c.isCredit) centered('MAUZO YA MKOPO', heavy(10)),
            rule(),
            centered(c.footer, heavy(11)),
          ],
        ),
      ),
    );

    return doc.save();
  }

  /// Built-in H10S printer — same Swahili admin layout as ESC/POS / PDF.
  static Future<void> printH10S(ReceiptContent c) async {
    Future<void> center(String text, {double size = 20, bool bold = false}) async {
      await PosPrinterPlugin.setAlign(Alignments.center);
      await PosPrinterPlugin.printText('$text\n', size, bold, false);
    }

    Future<void> left(String text, {double size = 20, bool bold = false}) async {
      await PosPrinterPlugin.setAlign(Alignments.left);
      await PosPrinterPlugin.printText('$text\n', size, bold, false);
    }

    Future<void> kv(String label, String value, {bool bold = false}) async {
      await PosPrinterPlugin.setAlign(Alignments.left);
      await PosPrinterPlugin.printTable(
        ['$label:', value],
        [1, 1],
        [0, 2],
        bold ? 22 : 20,
      );
    }

    Future<void> rule({bool heavy = false}) async {
      await center(
        heavy ? '================================' : '--------------------------------',
        size: 18,
      );
    }

    await PosPrinterPlugin.start();

    if (c.shopName.isNotEmpty) {
      await center(c.shopName, size: 28, bold: true);
    }
    for (final line in c.letterhead) {
      await center(line, size: 20);
    }
    for (final row in c.shopFacts) {
      await center('${row.label}: ${row.value}', size: 20);
    }
    await rule(heavy: true);
    await center('RISITI', size: 22, bold: true);
    await rule(heavy: true);
    for (final row in c.identifiers) {
      await kv(row.label, row.value);
    }
    if (c.cashierName.isNotEmpty) {
      await kv('Muuzaji', c.cashierName);
    }
    await rule();
    await center('Bidhaa Zilizonunuliwa', size: 20, bold: true);
    await rule();
    if (c.items.isEmpty) {
      await center('Hakuna bidhaa', size: 20);
    } else {
      for (final item in c.items) {
        await left(item.name, size: 22, bold: true);
        await PosPrinterPlugin.setAlign(Alignments.left);
        await PosPrinterPlugin.printTable(
          ['${item.qty} x ${item.unitPrice}', item.amount],
          [1, 1],
          [0, 2],
          20,
        );
      }
    }
    await rule();
    for (final row in c.totals) {
      await kv(row.label, row.value);
    }
    await rule(heavy: true);
    await center('Jumla ya Kulipa', size: 20, bold: true);
    await center(c.grandTotal, size: 28, bold: true);
    await rule(heavy: true);
    if (c.isCredit && c.creditBalance.isNotEmpty) {
      await kv('Mkopo Baki', c.creditBalance, bold: true);
    }
    await center('Njia ya Malipo:', size: 20);
    await center(c.paymentMethodLabel, size: 22, bold: true);
    if (c.isCredit) {
      await center('MAUZO YA MKOPO', size: 20, bold: true);
    }
    await rule();
    await center(c.footer, size: 20, bold: true);

    await PosPrinterPlugin.feedPaper(4);
    try {
      await PosPrinterPlugin.cutPaper();
    } catch (_) {}
    await PosPrinterPlugin.release();
  }

  /// ESC/POS for LAN 80mm — same sections/order as admin HTML + H10S.
  static Future<List<int>> buildBluetoothBytes(
    ReceiptContent c, {
    int paperMm = 80,
  }) async {
    final profile = await CapabilityProfile.load();
    final generator = Generator(
      paperMm == 58 ? PaperSize.mm58 : PaperSize.mm80,
      profile,
    );
    final bytes = <int>[];

    const left = PosStyles(align: PosAlign.left, bold: true);
    const right = PosStyles(align: PosAlign.right, bold: true);
    const center = PosStyles(align: PosAlign.center, bold: true);
    const centerTitle = PosStyles(
      align: PosAlign.center,
      bold: true,
      height: PosTextSize.size2,
      width: PosTextSize.size2,
    );
    const centerStrong = PosStyles(
      align: PosAlign.center,
      bold: true,
      height: PosTextSize.size2,
      width: PosTextSize.size1,
    );

    List<int> kv(String label, String value) => generator.row([
          PosColumn(text: _esc('$label:'), width: 5, styles: left),
          PosColumn(text: _esc(value), width: 7, styles: right),
        ]);

    bytes.addAll(generator.reset());
    // Prefer CP437-safe Latin so ZJ80 LAN matches readable admin slip.
    try {
      bytes.addAll(generator.setGlobalCodeTable('CP437'));
    } catch (_) {}

    if (c.shopName.isNotEmpty) {
      bytes.addAll(generator.text(_esc(c.shopName), styles: centerTitle));
    }
    for (final line in c.letterhead) {
      bytes.addAll(generator.text(_esc(line), styles: center));
    }
    for (final row in c.shopFacts) {
      bytes.addAll(generator.text(
        _esc('${row.label}: ${row.value}'),
        styles: center,
      ));
    }
    bytes.addAll(generator.hr(ch: '='));
    bytes.addAll(generator.text('RISITI', styles: centerStrong));
    bytes.addAll(generator.hr(ch: '='));
    for (final row in c.identifiers) {
      bytes.addAll(kv(row.label, row.value));
    }
    if (c.cashierName.isNotEmpty) {
      bytes.addAll(kv('Muuzaji', c.cashierName));
    }
    bytes.addAll(generator.hr());
    bytes.addAll(generator.text(
      _esc('Bidhaa Zilizonunuliwa'),
      styles: center,
    ));
    bytes.addAll(generator.hr());
    if (c.items.isEmpty) {
      bytes.addAll(generator.text('Hakuna bidhaa', styles: center));
    } else {
      for (final item in c.items) {
        bytes.addAll(generator.text(_esc(item.name), styles: left));
        bytes.addAll(generator.row([
          PosColumn(
            text: _esc('${item.qty} x ${item.unitPrice}'),
            width: 7,
            styles: left,
          ),
          PosColumn(text: _esc(item.amount), width: 5, styles: right),
        ]));
      }
    }
    bytes.addAll(generator.hr());
    for (final row in c.totals) {
      bytes.addAll(kv(row.label, row.value));
    }
    bytes.addAll(generator.hr(ch: '='));
    bytes.addAll(generator.text('Jumla ya Kulipa', styles: center));
    bytes.addAll(generator.text(_esc(c.grandTotal), styles: centerTitle));
    bytes.addAll(generator.hr(ch: '='));
    if (c.isCredit && c.creditBalance.isNotEmpty) {
      bytes.addAll(kv('Mkopo Baki', c.creditBalance));
    }
    bytes.addAll(generator.text('Njia ya Malipo:', styles: center));
    bytes.addAll(generator.text(
      _esc(c.paymentMethodLabel),
      styles: centerStrong,
    ));
    if (c.isCredit) {
      bytes.addAll(generator.text('MAUZO YA MKOPO', styles: centerStrong));
    }
    bytes.addAll(generator.hr());
    bytes.addAll(generator.text(_esc(c.footer), styles: centerStrong));
    bytes.addAll(generator.feed(3));
    bytes.addAll(generator.cut());
    return bytes;
  }

  /// Strip/normalize characters that break CP437 thermal printers.
  static String _esc(String value) => value
      .replaceAll('…', '...')
      .replaceAll('—', '-')
      .replaceAll('–', '-')
      .replaceAll('’', "'")
      .replaceAll('‘', "'")
      .replaceAll('“', '"')
      .replaceAll('”', '"')
      .replaceAll('⚠', '')
      .replaceAll(RegExp(r'[^\x09\x0A\x0D\x20-\x7E]'), '');
}
