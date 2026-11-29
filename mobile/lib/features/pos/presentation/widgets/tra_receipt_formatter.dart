import '../../../sales/domain/entities/sale_entity.dart';
import '../../../shops/domain/entities/shop_entity.dart';
import 'receipt_content.dart';

/// On-screen preview matching admin dashboard Swahili receipt layout.
class TraReceiptFormatter {
  TraReceiptFormatter._();

  static const int lineWidth = 42;

  static String divider([String ch = '-']) => ch * lineWidth;

  static String center(String text, [int width = lineWidth]) {
    final t = text.trim();
    if (t.length >= width) return t.substring(0, width);
    final pad = width - t.length;
    final left = pad ~/ 2;
    return (' ' * left) + t + (' ' * (pad - left));
  }

  static String kv(String label, String value, [int width = lineWidth]) {
    final l = '$label:'.trim();
    final v = value.trim();
    final space = width - l.length - v.length;
    if (space < 1) {
      return '$l\n${v.padLeft(width)}';
    }
    return l + (' ' * space) + v;
  }

  static List<String> buildLines({
    required SaleEntity sale,
    required ShopEntity shop,
  }) {
    return fromContent(ReceiptContent.from(sale: sale, shop: shop));
  }

  static List<String> fromContent(ReceiptContent c) {
    final lines = <String>[];
    if (c.shopName.isNotEmpty) lines.add(center(c.shopName));
    for (final line in c.letterhead) {
      lines.add(center(line));
    }
    for (final row in c.shopFacts) {
      lines.add(center('${row.label}: ${row.value}'));
    }
    lines.add(divider('='));
    lines.add(center('RISITI'));
    lines.add(divider('='));
    for (final row in c.identifiers) {
      lines.add(kv(row.label, row.value));
    }
    if (c.cashierName.isNotEmpty) {
      lines.add(kv('Muuzaji', c.cashierName));
    }
    lines.add(divider());
    lines.add(center('Bidhaa Zilizonunuliwa'));
    lines.add(divider());
    if (c.items.isEmpty) {
      lines.add(center('Hakuna bidhaa'));
    } else {
      for (final item in c.items) {
        lines.add(item.name);
        lines.add(kv('${item.qty} x ${item.unitPrice}', item.amount));
      }
    }
    lines.add(divider());
    for (final row in c.totals) {
      lines.add(kv(row.label, row.value));
    }
    lines.add(divider('='));
    lines.add(center('Jumla ya Kulipa'));
    lines.add(center(c.grandTotal));
    lines.add(divider('='));
    if (c.isCredit && c.creditBalance.isNotEmpty) {
      lines.add(kv('Mkopo Baki', c.creditBalance));
    }
    lines.add(center('Njia ya Malipo:'));
    lines.add(center(c.paymentMethodLabel));
    if (c.isCredit) lines.add(center('MAUZO YA MKOPO'));
    lines.add(divider());
    lines.add(center(c.footer));
    lines.add('');
    return lines;
  }
}
