<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Product;
use App\Models\Purchase;
use App\Models\PurchasePayment;
use App\Models\Sale;
use App\Models\Supplier;
use App\Support\BusinessTime;
use App\Support\ShopRole;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

// Carbon kept for type-hints on realizedProfitBreakdown bounds.

class DashboardController extends Controller
{
    /**
     * Realized margin from each sold line:
     * qty × (unit_sell − buying). Buying prefers sale_items.unit_cost snapshot.
     * Lines are split jumla/rejareja via sale_type, else inferred from product prices.
     *
     * @return array{total: float, jumla: float, rejareja: float, jumla_sales: float, rejareja_sales: float}
     */
    private function realizedProfitBreakdown(int $shopId, Carbon $from, ?Carbon $to = null, ?int $cashierId = null): array
    {
        $q = DB::table('sale_items')
            ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
            ->leftJoin('products', 'products.id', '=', 'sale_items.product_id')
            ->where('sales.shop_id', $shopId)
            ->where('sales.created_at', '>=', $from);

        if ($to) {
            $q->where('sales.created_at', '<=', $to);
        }
        if ($cashierId !== null) {
            $q->where('sales.cashier_id', $cashierId);
        }

        $rows = $q->get([
            'sale_items.quantity',
            'sale_items.unit_price',
            'sale_items.sale_type',
            'sale_items.unit_cost',
            'products.cost_price',
            'products.wholesale_price',
            'products.price',
        ]);

        $jumlaProfit = 0.0;
        $rejarejaProfit = 0.0;
        $jumlaSales = 0.0;
        $rejarejaSales = 0.0;

        foreach ($rows as $row) {
            $qty = (float) ($row->quantity ?? 0);
            $unit = (float) ($row->unit_price ?? 0);
            $buy = $row->unit_cost !== null
                ? (float) $row->unit_cost
                : (float) ($row->cost_price ?? 0);
            $lineSales = $qty * $unit;
            $lineProfit = $qty * ($unit - $buy);
            $kind = $this->classifySaleKind(
                $row->sale_type ?? null,
                $unit,
                (float) ($row->wholesale_price ?? 0),
                (float) ($row->price ?? 0),
            );
            if ($kind === 'jumla') {
                $jumlaProfit += $lineProfit;
                $jumlaSales += $lineSales;
            } else {
                $rejarejaProfit += $lineProfit;
                $rejarejaSales += $lineSales;
            }
        }

        return [
            'total' => round($jumlaProfit + $rejarejaProfit, 2),
            'jumla' => round($jumlaProfit, 2),
            'rejareja' => round($rejarejaProfit, 2),
            'jumla_sales' => round($jumlaSales, 2),
            'rejareja_sales' => round($rejarejaSales, 2),
        ];
    }

    private function classifySaleKind(?string $saleType, float $unitPrice, float $jumla, float $rejareja): string
    {
        $type = strtolower(trim((string) $saleType));
        if (in_array($type, ['wholesale', 'jumla'], true)) {
            return 'jumla';
        }
        if (in_array($type, ['retail', 'rejareja'], true)) {
            return 'rejareja';
        }
        if ($jumla <= 0 && $rejareja <= 0) {
            return 'rejareja';
        }
        if ($jumla <= 0) {
            return 'rejareja';
        }
        if ($rejareja <= 0) {
            return 'jumla';
        }
        $dJumla = abs($unitPrice - $jumla);
        $dRetail = abs($unitPrice - $rejareja);
        if ($dJumla <= $dRetail) {
            return 'jumla';
        }

        return 'rejareja';
    }

    private function realizedProfit(int $shopId, Carbon $from, ?Carbon $to = null, ?int $cashierId = null): float
    {
        return $this->realizedProfitBreakdown($shopId, $from, $to, $cashierId)['total'];
    }

    public function index(Request $request)
    {
        $user = $request->user();
        $shopId = $user->shop_id;
        $todayLocal = BusinessTime::today();
        [$todayStartUtc, $todayEndUtc] = BusinessTime::dayRange($todayLocal);
        $nowUtc = BusinessTime::now()->utc();
        $cashierId = strtolower(trim((string) $user->role)) === 'cashier'
            ? $user->id
            : null;

        $salesQuery = function () use ($shopId, $cashierId) {
            $q = Sale::forShop($shopId);
            if ($cashierId !== null) {
                $q->where('cashier_id', $cashierId);
            }

            return $q;
        };

        $todaySales = $salesQuery()
            ->where('created_at', '>=', $todayStartUtc)
            ->where('created_at', '<=', $todayEndUtc)
            ->get(['total']);

        $monthStartUtc = $todayLocal->copy()->startOfMonth()->utc();
        $weekStartUtc = $todayLocal->copy()->startOfWeek()->utc();

        $products = Product::forShop($shopId)->get(['stock', 'low_stock_threshold']);
        $lowStock = $products->filter(fn ($p) => (int) $p->stock <= (int) $p->low_stock_threshold)->count();

        $weekly = [];
        for ($i = 6; $i >= 0; $i--) {
            $day = $todayLocal->copy()->subDays($i);
            [$dayStart, $dayEnd] = BusinessTime::dayRange($day);
            $row = $salesQuery()
                ->where('created_at', '>=', $dayStart)
                ->where('created_at', '<=', $dayEnd)
                ->selectRaw('COUNT(*) as transactions, COALESCE(SUM(total),0) as total')
                ->first();
            $weekly[] = [
                'date' => $day->format('Y-m-d'),
                'transactions' => (int) ($row->transactions ?? 0),
                'total' => (float) ($row->total ?? 0),
            ];
        }

        $monthSalesAgg = $salesQuery()
            ->where('created_at', '>=', $monthStartUtc)
            ->where('created_at', '<=', $nowUtc)
            ->selectRaw('COUNT(*) as transactions, COALESCE(SUM(total),0) as total')
            ->first();

        return response()->json([
            'today_transactions' => $todaySales->count(),
            'today_total' => round((float) $todaySales->sum('total'), 2),
            'today_profit' => $this->realizedProfit($shopId, $todayStartUtc, $nowUtc, $cashierId),
            'week_profit' => $this->realizedProfit($shopId, $weekStartUtc, $nowUtc, $cashierId),
            'month_profit' => $this->realizedProfit($shopId, $monthStartUtc, $nowUtc, $cashierId),
            'month_total' => round((float) ($monthSalesAgg->total ?? 0), 2),
            'month_transactions' => (int) ($monthSalesAgg->transactions ?? 0),
            'total_products' => $products->count(),
            'low_stock_count' => $lowStock,
            'weekly_sales' => $weekly,
            'business_timezone' => BusinessTime::TIMEZONE,
            'business_date' => $todayLocal->toDateString(),
        ]);
    }

    public function superAdmin(Request $request)
    {
        $user = $request->user();
        if (! ShopRole::isSuperAdmin($user->role)) {
            return response()->json(['message' => 'Super admin only.'], 403);
        }

        $shopId = $user->shop_id;
        $todayLocal = BusinessTime::today();
        [$todayStartUtc, $todayEndUtc] = BusinessTime::dayRange($todayLocal);
        $nowUtc = BusinessTime::now()->utc();
        $weekStartUtc = $todayLocal->copy()->startOfWeek()->utc();
        $monthStartUtc = $todayLocal->copy()->startOfMonth()->utc();

        $todaySales = Sale::forShop($shopId)
            ->where('created_at', '>=', $todayStartUtc)
            ->where('created_at', '<=', $todayEndUtc)
            ->get(['payment_method', 'total']);

        $paymentSplit = [];
        foreach ($todaySales as $sale) {
            $method = strtolower(trim((string) ($sale->payment_method ?: 'cash')));
            if ($method === '') {
                $method = 'cash';
            }
            $paymentSplit[$method] = round(($paymentSplit[$method] ?? 0) + (float) $sale->total, 2);
        }

        $todayProfit = $this->realizedProfitBreakdown($shopId, $todayStartUtc, $nowUtc);
        $weekProfit = $this->realizedProfitBreakdown($shopId, $weekStartUtc, $nowUtc);
        $monthProfit = $this->realizedProfitBreakdown($shopId, $monthStartUtc, $nowUtc);

        $purchaseAgg = Purchase::forShop($shopId)
            ->where('status', '!=', 'cancelled')
            ->whereNotNull('supplier_id')
            ->select(
                'supplier_id',
                DB::raw('COUNT(*) as purchases_count'),
                DB::raw('COALESCE(SUM(subtotal),0) as purchases_total')
            )
            ->groupBy('supplier_id')
            ->get()
            ->keyBy('supplier_id');

        $todayPurchaseAgg = Purchase::forShop($shopId)
            ->where('status', '!=', 'cancelled')
            ->whereNotNull('supplier_id')
            ->where('purchased_at', '>=', $todayStartUtc->toDateTimeString())
            ->where('purchased_at', '<=', $todayEndUtc->toDateTimeString())
            ->select(
                'supplier_id',
                DB::raw('COUNT(*) as purchases_count'),
                DB::raw('COALESCE(SUM(subtotal),0) as purchases_total')
            )
            ->groupBy('supplier_id')
            ->get()
            ->keyBy('supplier_id');

        $paymentAgg = PurchasePayment::forShop($shopId)
            ->whereNotNull('supplier_id')
            ->select(
                'supplier_id',
                DB::raw('COALESCE(SUM(amount),0) as payments_total')
            )
            ->groupBy('supplier_id')
            ->get()
            ->keyBy('supplier_id');

        $suppliers = Supplier::forShop($shopId)->orderBy('name')->get()->map(function (Supplier $s) use ($purchaseAgg, $todayPurchaseAgg, $paymentAgg) {
            $p = $purchaseAgg->get($s->id);
            $todayP = $todayPurchaseAgg->get($s->id);
            $pay = $paymentAgg->get($s->id);
            $brought = (float) ($p->purchases_total ?? 0);
            $paid = (float) ($pay->payments_total ?? 0);

            return [
                'id' => $s->id,
                'name' => $s->name,
                'phone' => $s->phone,
                'purchases_count' => (int) ($p->purchases_count ?? 0),
                'today_purchases_count' => (int) ($todayP->purchases_count ?? 0),
                'today_purchases_total' => round((float) ($todayP->purchases_total ?? 0), 2),
                'brought_in' => round($brought, 2),
                'paid' => round($paid, 2),
                'open_debt' => max(0, round($brought - $paid, 2)),
            ];
        })->values();

        $supplierDebts = $suppliers
            ->filter(fn (array $row) => $row['open_debt'] > 0)
            ->sortByDesc('open_debt')
            ->values();

        $salesDebts = Customer::forShop($shopId)
            ->where('open_debt_balance', '>', 0)
            ->orderByDesc('open_debt_balance')
            ->limit(50)
            ->get()
            ->map(fn (Customer $c) => [
                'id' => $c->id,
                'name' => $c->name,
                'phone' => $c->phone,
                'open_debt' => round((float) $c->open_debt_balance, 2),
            ])
            ->values();

        return response()->json([
            'data' => [
                'business_timezone' => BusinessTime::TIMEZONE,
                'business_date' => $todayLocal->toDateString(),
                'sales_today' => [
                    'count' => $todaySales->count(),
                    'total' => round((float) $todaySales->sum('total'), 2),
                    'profit' => $todayProfit['total'],
                    'profit_jumla' => $todayProfit['jumla'],
                    'profit_rejareja' => $todayProfit['rejareja'],
                    'sales_jumla' => $todayProfit['jumla_sales'],
                    'sales_rejareja' => $todayProfit['rejareja_sales'],
                    'payment_split' => $paymentSplit,
                ],
                'week_profit' => $weekProfit['total'],
                'week_profit_jumla' => $weekProfit['jumla'],
                'week_profit_rejareja' => $weekProfit['rejareja'],
                'month_profit' => $monthProfit['total'],
                'month_profit_jumla' => $monthProfit['jumla'],
                'month_profit_rejareja' => $monthProfit['rejareja'],
                'suppliers' => $suppliers,
                'supplier_debts' => $supplierDebts,
                'sales_debts' => $salesDebts,
                'sales_debt_total' => round((float) $salesDebts->sum('open_debt'), 2),
                'supplier_debt_total' => round((float) $supplierDebts->sum('open_debt'), 2),
                'statements' => [
                    'title' => 'Supplier statements',
                    'description' => 'Each supplier statement is the buying record. A delivery line shows who brought the goods, their phone, which products, the quantity, and the total. A payment line shows what was paid and when. The running balance is the deni.',
                ],
            ],
        ]);
    }
}
