<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\CustomerDebt;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\StockMovement;
use App\Support\BusinessTime;
use App\Support\CreditDays;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SaleController extends Controller
{
    public function index(Request $request)
    {
        $user = $request->user();
        $query = Sale::forShop($user->shop_id)
            ->with(['items', 'shop', 'cashier'])
            ->orderByDesc('created_at');

        // Cashiers only see their own sales; owners/admins see the shop.
        if ($this->isCashierRole($user->role)) {
            $query->where('cashier_id', $user->id);
        }

        // Date filters use Africa/Dar_es_Salaam calendar days (DB times are UTC).
        if ($request->filled('date')) {
            [$start, $end] = BusinessTime::dayRange(BusinessTime::parseLocalDate((string) $request->date));
            $query->where('created_at', '>=', $start)->where('created_at', '<=', $end);
        }
        if ($request->filled('from')) {
            [$start] = BusinessTime::dayRange(BusinessTime::parseLocalDate((string) $request->from));
            $query->where('created_at', '>=', $start);
        }
        if ($request->filled('to')) {
            [, $end] = BusinessTime::dayRange(BusinessTime::parseLocalDate((string) $request->to));
            $query->where('created_at', '<=', $end);
        }

        // Default Mauzo list to today so history does not look like "mauzo ya siku".
        if (! $request->filled('date') && ! $request->filled('from') && ! $request->filled('to')) {
            [$start, $end] = BusinessTime::dayRange();
            $query->where('created_at', '>=', $start)->where('created_at', '<=', $end);
        }

        $limit = min(500, max(1, (int) $request->input('per_page', 200)));

        return response()->json([
            'data' => $query->limit($limit)->get()->map->toApiArray(),
        ]);
    }

    public function show(Request $request, string $id)
    {
        $user = $request->user();
        $query = Sale::forShop($user->shop_id)
            ->with(['items', 'shop', 'cashier'])
            ->where(function ($q) use ($id) {
                $q->where('id', $id)->orWhere('legacy_id', $id);
            });

        if ($this->isCashierRole($user->role)) {
            $query->where('cashier_id', $user->id);
        }

        $sale = $query->firstOrFail();

        return response()->json($sale->toApiArray());
    }

    private function isCashierRole(?string $role): bool
    {
        return in_array(strtolower(trim((string) $role)), ['cashier', 'cashier_2'], true);
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'items' => 'required|array|min:1',
            'items.*.product_id' => 'required',
            'items.*.quantity' => 'required|integer|min:1',
            'items.*.price' => 'nullable|numeric|min:0',
            'items.*.sale_type' => 'nullable|string|in:retail,wholesale,rejareja,jumla',
            'items.*.saleType' => 'nullable|string|in:retail,wholesale,rejareja,jumla',
            'sale_type' => 'nullable|string|in:retail,wholesale,rejareja,jumla',
            'saleType' => 'nullable|string|in:retail,wholesale,rejareja,jumla',
            'subtotal' => 'nullable|numeric|min:0',
            'tax' => 'nullable|numeric|min:0',
            'discount' => 'nullable|numeric|min:0',
            'total' => 'nullable|numeric|min:0',
            'payment_method' => 'nullable|string|max:50',
            'amount_tendered' => 'nullable|numeric|min:0',
            'cashier_id' => 'nullable',
            'shop_customer_id' => 'nullable',
            'customer_name' => 'nullable|string|max:255',
            'customer_phone' => 'nullable|string|max:50',
            'customer_address' => 'nullable|string|max:500',
            'customer_id_type' => 'nullable|string|max:50',
            'customer_id' => 'nullable|string|max:100',
            'discount_mode' => 'nullable|string|max:50',
            'manual_discount_percent' => 'nullable|numeric',
            'manual_discount_amount' => 'nullable|numeric',
            'apply_loyalty_discount' => 'nullable|boolean',
            'client_sale_id' => 'nullable|string|max:100',
            'credit_days' => 'nullable|integer|in:7,10',
            'debt_due_date' => 'nullable|date',
        ]);

        $user = $request->user();
        $shopId = $user->shop_id;

        $clientSaleId = $request->header('Idempotency-Key')
            ?: ($data['client_sale_id'] ?? null);
        if (is_string($clientSaleId)) {
            $clientSaleId = trim($clientSaleId);
            if ($clientSaleId === '') {
                $clientSaleId = null;
            }
        } else {
            $clientSaleId = null;
        }
        $data['client_sale_id'] = $clientSaleId;

        if ($clientSaleId) {
            $existing = Sale::forShop($shopId)
                ->where('client_sale_id', $clientSaleId)
                ->with(['items', 'shop', 'cashier'])
                ->first();
            if ($existing) {
                return response()->json($existing->toApiArray(), 200);
            }
        }

        try {
            $sale = DB::transaction(function () use ($data, $user, $shopId, $clientSaleId) {
                if ($clientSaleId) {
                    $existing = Sale::forShop($shopId)
                        ->where('client_sale_id', $clientSaleId)
                        ->lockForUpdate()
                        ->with(['items', 'shop', 'cashier'])
                        ->first();
                    if ($existing) {
                        return $existing;
                    }
                }

                $lineRows = [];
                $computedSubtotal = 0;

                foreach ($data['items'] as $item) {
                    $product = Product::forShop($shopId)
                        ->where(function ($q) use ($item) {
                            $q->where('id', $item['product_id'])
                                ->orWhere('legacy_id', (string) $item['product_id']);
                        })
                        ->lockForUpdate()
                        ->first();

                    if (! $product) {
                        abort(422, 'Product not found: '.$item['product_id']);
                    }

                    $qty = (int) $item['quantity'];
                    if ($product->stock < $qty) {
                        abort(422, "Insufficient stock for {$product->name}. Available: {$product->stock}");
                    }

                    $saleType = $this->normalizeSaleType(
                        $item['sale_type'] ?? $item['saleType'] ?? $data['sale_type'] ?? $data['saleType'] ?? null
                    );
                    if ($saleType === null && isset($item['price'])) {
                        $saleType = $this->inferSaleTypeFromPrice(
                            (float) $item['price'],
                            (float) $product->wholesale_price,
                            (float) $product->price
                        );
                    }
                    if ($saleType === null) {
                        $saleType = 'retail';
                    }

                    if (isset($item['price'])) {
                        $unitPrice = (float) $item['price'];
                    } elseif ($saleType === 'wholesale') {
                        $unitPrice = (float) $product->wholesale_price;
                    } else {
                        $unitPrice = (float) $product->price;
                    }
                    $lineTotal = $unitPrice * $qty;
                    $computedSubtotal += $lineTotal;
                    $unitCost = (float) $product->cost_price;

                    $lineRows[] = compact('product', 'qty', 'unitPrice', 'lineTotal', 'saleType', 'unitCost');
                }

                $subtotal = isset($data['subtotal']) ? (float) $data['subtotal'] : $computedSubtotal;
                $tax = (float) ($data['tax'] ?? 0);
                $discount = (float) ($data['discount'] ?? 0);
                $total = isset($data['total']) ? (float) $data['total'] : max(0, $subtotal + $tax - $discount);

                $paymentMethod = strtolower(trim((string) ($data['payment_method'] ?? 'cash')));
                if ($paymentMethod === '') {
                    $paymentMethod = 'cash';
                }
                $isCredit = $paymentMethod === 'credit';
                $isCashLike = in_array($paymentMethod, ['cash', 'mobile', 'mobile_money', 'mpesa', 'bank', 'card'], true);

                $tendered = isset($data['amount_tendered']) ? (float) $data['amount_tendered'] : null;
                if ($isCredit) {
                    $tendered = $tendered ?? 0.0;
                } elseif ($isCashLike && $tendered === null) {
                    $tendered = $total;
                }
                $received = $tendered !== null ? max(0, $tendered) : $total;
                $creditRemainder = $isCredit
                    ? $total
                    : ($isCashLike ? max(0, $total - $received) : 0.0);
                $change = $isCashLike ? max(0, $received - $total) : null;

                $customer = null;
                if (! empty($data['shop_customer_id'])) {
                    $customer = Customer::forShop($shopId)
                        ->where(function ($q) use ($data) {
                            $q->where('id', $data['shop_customer_id'])
                                ->orWhere('legacy_id', (string) $data['shop_customer_id']);
                        })
                        ->lockForUpdate()
                        ->first();
                }

                $needsCustomer = $isCredit || $creditRemainder > 0.009;
                if (! $customer && $needsCustomer) {
                    $name = trim((string) ($data['customer_name'] ?? ''));
                    $phone = trim((string) ($data['customer_phone'] ?? ''));
                    if ($name === '' && $phone === '') {
                        abort(422, $isCredit
                            ? 'Credit sale needs a customer — who owes the shop?'
                            : 'Partial payment needs a customer for the remaining credit.');
                    }
                    if ($name === '') {
                        $name = $phone;
                    }
                    $customer = Customer::create([
                        'shop_id' => $shopId,
                        'name' => $name,
                        'phone' => $phone !== '' ? $phone : null,
                        'is_active' => true,
                    ]);
                }

                $customerId = $customer?->id;

                $serial = 'SN-'.now()->format('YmdHis').'-'.random_int(100, 999);

                $sale = Sale::create([
                    'shop_id' => $shopId,
                    'cashier_id' => $user->id,
                    'customer_id' => $customerId,
                    'serial_number' => $serial,
                    'client_sale_id' => $clientSaleId,
                    'payment_method' => $paymentMethod,
                    'subtotal' => $subtotal,
                    'tax' => $tax,
                    'discount' => $discount,
                    'total' => $total,
                    'amount_tendered' => $isCredit ? 0 : $received,
                    'change_amount' => $change,
                    'customer_name' => $data['customer_name'] ?? $customer?->name,
                    'customer_phone' => $data['customer_phone'] ?? $customer?->phone,
                    'customer_address' => $data['customer_address'] ?? null,
                    'customer_id_type' => $data['customer_id_type'] ?? null,
                    'customer_id_number' => $data['customer_id'] ?? null,
                    'discount_mode' => $data['discount_mode'] ?? null,
                    'manual_discount_percent' => $data['manual_discount_percent'] ?? null,
                    'manual_discount_amount' => $data['manual_discount_amount'] ?? null,
                    'apply_loyalty_discount' => (bool) ($data['apply_loyalty_discount'] ?? false),
                    'status' => 'completed',
                ]);

                foreach ($lineRows as $row) {
                    /** @var Product $product */
                    $product = $row['product'];
                    SaleItem::create([
                        'sale_id' => $sale->id,
                        'product_id' => $product->id,
                        'product_name' => $product->name,
                        'quantity' => $row['qty'],
                        'unit_price' => $row['unitPrice'],
                        'line_total' => $row['lineTotal'],
                        'sale_type' => $row['saleType'],
                        'unit_cost' => $row['unitCost'],
                    ]);

                    $product->decrement('stock', $row['qty']);

                    StockMovement::create([
                        'shop_id' => $shopId,
                        'product_id' => $product->id,
                        'branch_id' => $user->branch_id,
                        'quantity' => -$row['qty'],
                        'type' => 'out',
                        'cost_price' => $product->cost_price,
                        'notes' => 'POS sale '.$serial,
                        'created_by' => $user->id,
                    ]);
                }

                if ($customer) {
                    $customer->refresh();
                    $customer = Customer::where('id', $customer->id)->lockForUpdate()->first();
                    if ($customer) {
                        $customer->purchase_count = (int) $customer->purchase_count + 1;
                        $customer->total_spent = (float) $customer->total_spent + $total;
                        $customer->save();
                    }
                }

                if ($customer && $creditRemainder > 0.009) {
                    $debtNote = $isCredit
                        ? 'POS sale '.$serial
                        : 'Partial pay on POS sale '.$serial;
                    $creditDays = isset($data['credit_days'])
                        ? (int) $data['credit_days']
                        : null;
                    $creditDays = CreditDays::requireForCredit($creditDays);
                    $dueDate = CreditDays::resolveDueDate(
                        $creditDays,
                        $data['debt_due_date'] ?? null,
                    );
                    CustomerDebt::firstOrCreate(
                        ['sale_id' => $sale->id],
                        [
                            'shop_id' => $shopId,
                            'customer_id' => $customer->id,
                            'amount' => $creditRemainder,
                            'amount_paid' => 0,
                            'status' => 'open',
                            'note' => $debtNote,
                            'due_date' => $dueDate,
                        ]
                    );
                    CustomerDebt::recomputeOpenBalance($customer->fresh());
                }

                return $sale->load(['items', 'shop', 'cashier']);
            });
        } catch (\Illuminate\Database\UniqueConstraintViolationException $e) {
            if ($clientSaleId) {
                $existing = Sale::forShop($shopId)
                    ->where('client_sale_id', $clientSaleId)
                    ->with(['items', 'shop', 'cashier'])
                    ->first();
                if ($existing) {
                    return response()->json($existing->toApiArray(), 200);
                }
            }
            throw $e;
        }

        return response()->json($sale->toApiArray(), 201);
    }

    private function normalizeSaleType(mixed $raw): ?string
    {
        if ($raw === null || $raw === '') {
            return null;
        }
        $v = strtolower(trim((string) $raw));

        return match ($v) {
            'wholesale', 'jumla' => 'wholesale',
            'retail', 'rejareja' => 'retail',
            default => null,
        };
    }

    private function inferSaleTypeFromPrice(float $unitPrice, float $jumla, float $rejareja): string
    {
        if ($jumla <= 0 && $rejareja <= 0) {
            return 'retail';
        }
        if ($jumla <= 0) {
            return 'retail';
        }
        if ($rejareja <= 0) {
            return 'wholesale';
        }
        $dJumla = abs($unitPrice - $jumla);
        $dRetail = abs($unitPrice - $rejareja);
        if ($dJumla === $dRetail) {
            // Prefer jumla when prices collide and unit matches jumla exactly.
            return $dJumla < 0.009 ? 'wholesale' : 'retail';
        }

        return $dJumla < $dRetail ? 'wholesale' : 'retail';
    }
}
