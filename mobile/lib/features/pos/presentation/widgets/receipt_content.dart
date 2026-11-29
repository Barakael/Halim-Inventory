import 'package:intl/intl.dart';

import '../../../../core/utils/currency_formatter.dart';
import '../../../sales/domain/entities/sale_entity.dart';
import '../../../shops/domain/entities/shop_entity.dart';

class ReceiptKv {
  const ReceiptKv(this.label, this.value);
  final String label;
  final String value;
}

class ReceiptItemLine {
  const ReceiptItemLine({
    required this.qty,
    required this.name,
    required this.unitPrice,
    required this.amount,
  });

  final String qty;
  final String name;
  final String unitPrice;
  final String amount;
}

/// Shop receipt aligned with admin dashboard HTML (`renderSaleReceiptHtml`).
class ReceiptContent {
  const ReceiptContent({
    required this.shopName,
    required this.letterhead,
    required this.shopFacts,
    required this.identifiers,
    required this.customer,
    required this.items,
    required this.totals,
    required this.grandTotal,
    required this.payment,
    required this.receiptNo,
    this.cashierName = '',
    this.paymentMethodLabel = '',
    this.isCredit = false,
    this.creditBalance = '',
    this.footer = 'Karibu sana Kasi mpya',
  });

  final String shopName;
  final List<String> letterhead;
  final List<ReceiptKv> shopFacts;
  final List<ReceiptKv> identifiers;
  final List<ReceiptKv> customer;
  final List<ReceiptItemLine> items;
  final List<ReceiptKv> totals;
  final String grandTotal;
  final List<ReceiptKv> payment;
  final String receiptNo;
  final String cashierName;
  final String paymentMethodLabel;
  final bool isCredit;
  final String creditBalance;
  final String footer;

  factory ReceiptContent.from({
    required SaleEntity sale,
    required ShopEntity shop,
  }) {
    // Same number style as admin `renderSaleReceiptHtml` (en-US locale).
    final amt = CurrencyFormatter.formatReceiptAmount;
    final receiptNo =
        sale.serialNumber.isNotEmpty ? sale.serialNumber : 'RCP-${sale.id}';
    final when = sale.createdAt.toLocal();
    final dateStr =
        '${DateFormat('dd/MM/yyyy').format(when)} ${DateFormat('HH:mm').format(when)}';

    final method = sale.paymentMethod.toLowerCase().trim();
    final isCredit = method == 'credit' || method.contains('deni');
    final paid = isCredit ? 0.0 : sale.amountTendered.clamp(0.0, double.infinity);
    final creditRemainder = isCredit
        ? sale.total
        : (sale.total - paid).clamp(0.0, sale.total);

    // Admin slip always brands as HASLIM GROUP (+ address / phones).
    final letterhead = <String>[];
    if (!_blank(shop.address)) letterhead.add(shop.address.trim());

    final tel = !_blank(shop.mobile)
        ? shop.mobile!.trim()
        : (!_blank(shop.phone) ? shop.phone.trim() : '+255717580918');

    final shopFacts = <ReceiptKv>[
      ReceiptKv('Tel', tel),
      const ReceiptKv('Tel', '+255676677747'),
    ];

    final customerName = !_blank(sale.customerName) ? sale.customerName!.trim() : null;

    final identifiers = <ReceiptKv>[
      ReceiptKv('Namba', receiptNo),
      ReceiptKv('Tarehe', dateStr),
      if (customerName != null) ReceiptKv('Mteja', customerName),
    ];

    final items = sale.items
        .map(
          (item) => ReceiptItemLine(
            qty: '${item.quantity}',
            name: item.productName.trim(),
            unitPrice: amt(item.unitPrice),
            amount: amt(item.subtotal),
          ),
        )
        .toList();

    final totals = <ReceiptKv>[
      if (sale.discount > 0) ReceiptKv('Punguzo', '-${amt(sale.discount)}'),
    ];

    const footer = 'Karibu sana Kasi mpya';

    return ReceiptContent(
      shopName: 'HASLIM GROUP',
      letterhead: letterhead,
      shopFacts: shopFacts,
      identifiers: identifiers,
      customer: const [],
      items: items,
      totals: totals,
      grandTotal: 'TZS ${amt(sale.total)}',
      payment: [
        ReceiptKv('Njia ya Malipo', _payLabelSw(sale.paymentMethod)),
      ],
      receiptNo: receiptNo,
      cashierName: '',
      paymentMethodLabel: _payLabelSw(sale.paymentMethod),
      isCredit: isCredit,
      creditBalance: creditRemainder > 0.009 ? amt(creditRemainder) : '',
      footer: footer,
    );
  }

  static bool _blank(String? value) {
    if (value == null) return true;
    final v = value.trim();
    if (v.isEmpty) return true;
    final lower = v.toLowerCase();
    return lower == 'walk-in customer' ||
        lower == 'walk in customer' ||
        lower == 'n/a' ||
        lower == 'null' ||
        v == '0000000000';
  }

  static String _payLabelSw(String method) {
    switch (method.toLowerCase().trim()) {
      case 'cash':
        return 'Pesa Taslimu';
      case 'mpesa':
        return 'M-Pesa';
      case 'airtel':
        return 'Airtel Money';
      case 'tigo':
        return 'Tigo Pesa';
      case 'bank':
        return 'Bank Transfer';
      case 'credit':
        return 'Mkopo';
      case 'card':
        return 'Card';
      case 'mobile':
      case 'mobile_money':
        return 'Mobile Money';
      default:
        return method.isEmpty ? '—' : method.toUpperCase();
    }
  }
}
