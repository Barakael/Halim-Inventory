<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\MillBatch;
use App\Models\MillBuyer;
use App\Models\MillBuyerDebt;
use App\Models\MillBuyerDebtPayment;
use App\Models\MillIntake;
use App\Models\MillPackSale;
use App\Models\MillProduct;
use App\Models\MillStockMovement;
use App\Support\CreditDays;
use App\Support\ShopRole;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class MillController extends Controller
{
    private function assertMillAccess(Request $request): void
    {
        $role = ShopRole::normalize($request->user()->role);
        if (! in_array($role, ['supervisor', 'super_admin'], true)) {
            abort(403, 'Mill access denied.');
        }
    }

    private function ensureMillProducts(int $shopId): void
    {
        foreach (['sembe', 'dona'] as $type) {
            foreach ([5, 10, 25] as $kg) {
                MillProduct::firstOrCreate(
                    ['shop_id' => $shopId, 'product_type' => $type, 'pack_kg' => $kg],
                    ['stock' => 0, 'unit_price' => 0, 'is_active' => true]
                );
            }
        }
    }

    private function adjustStock(
        MillProduct $product,
        int $delta,
        string $type,
        ?int $userId,
        ?string $reference = null,
        ?string $notes = null
    ): MillProduct {
        $product->stock = max(0, (int) $product->stock + $delta);
        $product->save();
        MillStockMovement::create([
            'shop_id' => $product->shop_id,
            'mill_product_id' => $product->id,
            'type' => $type,
            'quantity' => $delta,
            'stock_after' => $product->stock,
            'reference' => $reference,
            'notes' => $notes,
            'created_by' => $userId,
        ]);

        return $product->fresh();
    }

    public function dashboard(Request $request)
    {
        if (! ShopRole::isSuperAdmin($request->user()->role)) {
            abort(403, 'Mill analytics are for super admin only.');
        }
        $shopId = $request->user()->shop_id;
        $this->ensureMillProducts($shopId);

        $sales = MillPackSale::forShop($shopId)->orderByDesc('id')->limit(50)->get();
        $byType = MillPackSale::forShop($shopId)
            ->selectRaw('product_type, pack_kg, SUM(pack_count) as packs, SUM(total) as revenue')
            ->groupBy('product_type', 'pack_kg')
            ->get();

        return response()->json([
            'maize_kg_in' => round((float) MillIntake::forShop($shopId)->sum('maize_kg'), 2),
            'maize_kg_processed' => round((float) MillBatch::forShop($shopId)->sum('maize_kg_used'), 2),
            'sembe_kg' => round((float) MillBatch::forShop($shopId)->sum('sembe_kg'), 2),
            'dona_kg' => round((float) MillBatch::forShop($shopId)->sum('dona_kg'), 2),
            'pack_sales_total' => round((float) MillPackSale::forShop($shopId)->sum('total'), 2),
            'agent_debt_open' => round(
                (float) MillIntake::forShop($shopId)->where('status', 'open')->get()
                    ->sum(fn (MillIntake $i) => max(0, (float) $i->total_cost - (float) $i->amount_paid)),
                2
            ),
            'buyer_debt_open' => round(
                (float) MillBuyerDebt::forShop($shopId)->where('status', 'open')->get()
                    ->sum(fn (MillBuyerDebt $d) => $d->balance()),
                2
            ),
            'sales_by_ujazo' => $byType->map(fn ($r) => [
                'product_type' => $r->product_type,
                'pack_kg' => (int) $r->pack_kg,
                'packs' => (int) $r->packs,
                'revenue' => round((float) $r->revenue, 2),
            ])->values(),
            'stock' => MillProduct::forShop($shopId)->orderBy('product_type')->orderBy('pack_kg')->get()->map->toApiArray(),
            'recent_sales' => $sales->map->toApiArray(),
        ]);
    }

    // ── Manunuzi (intakes) ───────────────────────────────────────────

    public function intakes(Request $request)
    {
        $this->assertMillAccess($request);

        return response()->json([
            'data' => MillIntake::forShop($request->user()->shop_id)
                ->with('supplier')
                ->orderByDesc('id')
                ->limit(100)
                ->get()
                ->map->toApiArray(),
        ]);
    }

    public function storeIntake(Request $request)
    {
        $this->assertMillAccess($request);
        $data = $request->validate([
            'supplier_id' => 'nullable',
            'agent_name' => 'nullable|string|max:255',
            'maize_kg' => 'required|numeric|min:0.01',
            'unit_cost' => 'nullable|numeric|min:0',
            'payment_type' => 'nullable|string|in:cash,credit',
            'credit_days' => 'nullable|integer|in:7,10',
            'notes' => 'nullable|string|max:1000',
        ]);

        $shopId = $request->user()->shop_id;
        $paymentType = $data['payment_type'] ?? 'cash';
        $kg = (float) $data['maize_kg'];
        $unit = (float) ($data['unit_cost'] ?? 0);
        $total = round($kg * $unit, 2);
        $creditDays = null;
        $due = null;
        if ($paymentType === 'credit') {
            $creditDays = CreditDays::requireForCredit(
                isset($data['credit_days']) ? (int) $data['credit_days'] : null
            );
            $due = CreditDays::resolveDueDate($creditDays);
        }

        $intake = MillIntake::create([
            'shop_id' => $shopId,
            'supplier_id' => null,
            'agent_name' => $data['agent_name'] ?? null,
            'maize_kg' => $kg,
            'unit_cost' => $unit,
            'total_cost' => $total,
            'payment_type' => $paymentType,
            'credit_days' => $creditDays,
            'due_date' => $due,
            'amount_paid' => $paymentType === 'cash' ? $total : 0,
            'status' => $paymentType === 'cash' ? 'paid' : 'open',
            'notes' => $data['notes'] ?? null,
            'created_by' => $request->user()->id,
        ]);

        return response()->json($intake->toApiArray(), 201);
    }

    // ── Usagaji (batches) → mill stock ───────────────────────────────

    public function batches(Request $request)
    {
        $this->assertMillAccess($request);

        return response()->json([
            'data' => MillBatch::forShop($request->user()->shop_id)
                ->orderByDesc('id')
                ->limit(100)
                ->get()
                ->map->toApiArray(),
        ]);
    }

    public function storeBatch(Request $request)
    {
        $this->assertMillAccess($request);
        $data = $request->validate([
            'mill_intake_id' => 'nullable|integer',
            'maize_kg_used' => 'required|numeric|min:0.01',
            'sembe_kg' => 'nullable|numeric|min:0',
            'dona_kg' => 'nullable|numeric|min:0',
            'sembe_pack_kg' => 'nullable|integer|in:5,10,25',
            'dona_pack_kg' => 'nullable|integer|in:5,10,25',
            'notes' => 'nullable|string|max:1000',
        ]);

        $shopId = $request->user()->shop_id;
        $this->ensureMillProducts($shopId);

        $batch = DB::transaction(function () use ($request, $data, $shopId) {
            $batch = MillBatch::create([
                'shop_id' => $shopId,
                'mill_intake_id' => $data['mill_intake_id'] ?? null,
                'maize_kg_used' => $data['maize_kg_used'],
                'sembe_kg' => $data['sembe_kg'] ?? 0,
                'dona_kg' => $data['dona_kg'] ?? 0,
                'notes' => $data['notes'] ?? null,
                'created_by' => $request->user()->id,
            ]);

            // Convert yield kg into packs of chosen ujazo (default 25kg)
            foreach ([
                ['sembe', (float) ($data['sembe_kg'] ?? 0), (int) ($data['sembe_pack_kg'] ?? 25)],
                ['dona', (float) ($data['dona_kg'] ?? 0), (int) ($data['dona_pack_kg'] ?? 25)],
            ] as [$type, $kg, $packKg]) {
                if ($kg < $packKg) {
                    continue;
                }
                $packs = (int) floor($kg / $packKg);
                if ($packs < 1) {
                    continue;
                }
                $product = MillProduct::forShop($shopId)
                    ->where('product_type', $type)
                    ->where('pack_kg', $packKg)
                    ->first();
                if ($product) {
                    $this->adjustStock(
                        $product,
                        $packs,
                        'batch_in',
                        $request->user()->id,
                        'batch-'.$batch->id,
                        "Usagaji {$type} {$kg}kg → {$packs}×{$packKg}kg"
                    );
                }
            }

            return $batch;
        });

        return response()->json($batch->toApiArray(), 201);
    }

    // ── Products / Stoo ──────────────────────────────────────────────

    public function products(Request $request)
    {
        $this->assertMillAccess($request);
        $shopId = $request->user()->shop_id;
        $this->ensureMillProducts($shopId);

        return response()->json([
            'data' => MillProduct::forShop($shopId)
                ->orderBy('product_type')
                ->orderBy('pack_kg')
                ->get()
                ->map->toApiArray(),
        ]);
    }

    public function restock(Request $request)
    {
        $this->assertMillAccess($request);
        $data = $request->validate([
            'mill_product_id' => 'required|integer',
            'quantity' => 'required|integer|min:1',
            'unit_price' => 'nullable|numeric|min:0',
            'notes' => 'nullable|string|max:1000',
        ]);
        $shopId = $request->user()->shop_id;
        $product = MillProduct::forShop($shopId)->where('id', $data['mill_product_id'])->firstOrFail();
        if (isset($data['unit_price'])) {
            $product->unit_price = $data['unit_price'];
            $product->save();
        }
        $product = $this->adjustStock(
            $product,
            (int) $data['quantity'],
            'restock',
            $request->user()->id,
            null,
            $data['notes'] ?? null
        );

        return response()->json($product->toApiArray());
    }

    public function adjustStockEndpoint(Request $request)
    {
        $this->assertMillAccess($request);
        $data = $request->validate([
            'mill_product_id' => 'required|integer',
            'quantity' => 'required|integer', // can be negative
            'notes' => 'nullable|string|max:1000',
        ]);
        $shopId = $request->user()->shop_id;
        $product = MillProduct::forShop($shopId)->where('id', $data['mill_product_id'])->firstOrFail();
        $product = $this->adjustStock(
            $product,
            (int) $data['quantity'],
            'adjust',
            $request->user()->id,
            null,
            $data['notes'] ?? null
        );

        return response()->json($product->toApiArray());
    }

    public function stockMovements(Request $request)
    {
        $this->assertMillAccess($request);

        return response()->json([
            'data' => MillStockMovement::where('shop_id', $request->user()->shop_id)
                ->with('product')
                ->orderByDesc('id')
                ->limit(100)
                ->get()
                ->map->toApiArray(),
        ]);
    }

    // ── Buyers (Wateja mashineni) ────────────────────────────────────

    public function buyers(Request $request)
    {
        $this->assertMillAccess($request);

        return response()->json([
            'data' => MillBuyer::forShop($request->user()->shop_id)
                ->orderBy('name')
                ->get()
                ->map->toApiArray(),
        ]);
    }

    public function storeBuyer(Request $request)
    {
        $this->assertMillAccess($request);
        $data = $request->validate([
            'name' => 'required|string|max:255',
            'phone' => 'nullable|string|max:50',
            'notes' => 'nullable|string|max:1000',
        ]);
        $buyer = MillBuyer::create([
            'shop_id' => $request->user()->shop_id,
            'name' => $data['name'],
            'phone' => $data['phone'] ?? null,
            'notes' => $data['notes'] ?? null,
            'is_active' => true,
        ]);

        return response()->json($buyer->toApiArray(), 201);
    }

    public function updateBuyer(Request $request, string $id)
    {
        $this->assertMillAccess($request);
        $buyer = MillBuyer::forShop($request->user()->shop_id)->where('id', $id)->firstOrFail();
        $data = $request->validate([
            'name' => 'sometimes|required|string|max:255',
            'phone' => 'nullable|string|max:50',
            'notes' => 'nullable|string|max:1000',
            'is_active' => 'nullable|boolean',
        ]);
        $buyer->fill($data);
        $buyer->save();

        return response()->json($buyer->toApiArray());
    }

    // ── Madeni wanunuzi ──────────────────────────────────────────────

    public function debts(Request $request)
    {
        $this->assertMillAccess($request);
        $query = MillBuyerDebt::forShop($request->user()->shop_id)
            ->with(['buyer', 'payments'])
            ->orderByDesc('id');
        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }

        return response()->json([
            'data' => $query->limit(200)->get()->map->toApiArray(),
        ]);
    }

    public function payDebt(Request $request, string $id)
    {
        $this->assertMillAccess($request);
        $debt = MillBuyerDebt::forShop($request->user()->shop_id)
            ->with('buyer')
            ->where('id', $id)
            ->firstOrFail();
        $data = $request->validate([
            'amount' => 'required|numeric|min:0.01',
            'payment_method' => 'nullable|string|max:50',
            'reference' => 'nullable|string|max:255',
            'note' => 'nullable|string|max:1000',
            'receipt' => 'nullable|file|mimes:jpg,jpeg,png,webp,pdf|max:10240',
            'receipt_base64' => 'nullable|string',
            'receipt_filename' => 'nullable|string|max:255',
        ]);

        $amount = (float) $data['amount'];
        if ($amount > $debt->balance() + 0.009) {
            abort(422, 'Kiasi kinazidi deni.');
        }

        $path = $this->storeMillReceipt($request, $data, $request->user()->shop_id);

        $payment = DB::transaction(function () use ($request, $debt, $data, $amount, $path) {
            $payment = MillBuyerDebtPayment::create([
                'shop_id' => $debt->shop_id,
                'mill_buyer_debt_id' => $debt->id,
                'amount' => $amount,
                'payment_method' => $data['payment_method'] ?? 'cash',
                'reference' => $data['reference'] ?? null,
                'note' => $data['note'] ?? null,
                'receipt_path' => $path,
                'paid_at' => now(),
                'created_by' => $request->user()->id,
            ]);
            $debt->amount_paid = round((float) $debt->amount_paid + $amount, 2);
            if ($debt->balance() <= 0.009) {
                $debt->status = 'paid';
                $debt->amount_paid = $debt->amount;
            }
            $debt->save();
            MillBuyerDebt::recomputeOpenBalance($debt->buyer);

            return $payment;
        });

        return response()->json([
            'data' => $payment->toApiArray(),
            'debt' => $debt->fresh(['buyer', 'payments'])->toApiArray(),
        ]);
    }

    // ── Mauzo / POS ──────────────────────────────────────────────────

    public function packSales(Request $request)
    {
        $this->assertMillAccess($request);
        $query = MillPackSale::forShop($request->user()->shop_id)
            ->with('buyer')
            ->orderByDesc('id');
        if ($request->filled('product_type')) {
            $query->where('product_type', $request->product_type);
        }
        if ($request->filled('pack_kg')) {
            $query->where('pack_kg', (int) $request->pack_kg);
        }
        if ($request->filled('from')) {
            $query->whereDate('created_at', '>=', $request->from);
        }
        if ($request->filled('to')) {
            $query->whereDate('created_at', '<=', $request->to);
        }

        return response()->json([
            'data' => $query->limit(200)->get()->map(function (MillPackSale $s) {
                $row = $s->toApiArray();
                $row['mill_buyer_id'] = $s->mill_buyer_id;
                $row['buyer_name'] = $s->buyer_name ?: $s->buyer?->name;

                return $row;
            }),
        ]);
    }

    public function storePackSale(Request $request)
    {
        $this->assertMillAccess($request);
        $data = $request->validate([
            'mill_buyer_id' => 'nullable|integer',
            'buyer_name' => 'nullable|string|max:255',
            'buyer_phone' => 'nullable|string|max:50',
            'mill_product_id' => 'nullable|integer',
            'product_type' => 'required_without_all:mill_product_id,items|string|in:sembe,dona',
            'pack_kg' => 'required_without_all:mill_product_id,items|integer|in:5,10,25',
            'pack_count' => 'required_without:items|integer|min:1',
            'unit_price' => 'nullable|numeric|min:0',
            'payment_type' => 'nullable|string|in:cash,credit',
            'credit_days' => 'nullable|integer|in:7,10',
            'notes' => 'nullable|string|max:1000',
            // POS cart: items[{mill_product_id, pack_count, unit_price?}]
            'items' => 'nullable|array|min:1',
            'items.*.mill_product_id' => 'required_with:items|integer',
            'items.*.pack_count' => 'required_with:items|integer|min:1',
            'items.*.unit_price' => 'nullable|numeric|min:0',
        ]);

        $shopId = $request->user()->shop_id;
        $this->ensureMillProducts($shopId);
        $paymentType = $data['payment_type'] ?? 'cash';

        $lines = $data['items'] ?? null;
        if (! $lines) {
            $lines = [[
                'mill_product_id' => $data['mill_product_id'] ?? null,
                'product_type' => $data['product_type'] ?? null,
                'pack_kg' => $data['pack_kg'] ?? null,
                'pack_count' => $data['pack_count'],
                'unit_price' => $data['unit_price'] ?? null,
            ]];
        }

        $sales = DB::transaction(function () use ($request, $data, $shopId, $paymentType, $lines) {
            $buyer = null;
            if (! empty($data['mill_buyer_id'])) {
                $buyer = MillBuyer::forShop($shopId)->where('id', $data['mill_buyer_id'])->first();
            }
            if (! $buyer && ! empty($data['buyer_name'])) {
                $buyer = MillBuyer::create([
                    'shop_id' => $shopId,
                    'name' => trim($data['buyer_name']),
                    'phone' => $data['buyer_phone'] ?? null,
                    'is_active' => true,
                ]);
            }
            if ($paymentType === 'credit' && ! $buyer) {
                abort(422, 'Chagua au andika mnunuzi wa mashineni kwa deni.');
            }

            $creditDays = null;
            $due = null;
            if ($paymentType === 'credit') {
                $creditDays = CreditDays::requireForCredit(
                    isset($data['credit_days']) ? (int) $data['credit_days'] : null
                );
                $due = CreditDays::resolveDueDate($creditDays);
            }

            $created = [];
            foreach ($lines as $line) {
                $product = null;
                if (! empty($line['mill_product_id'])) {
                    $product = MillProduct::forShop($shopId)->where('id', $line['mill_product_id'])->firstOrFail();
                } else {
                    $product = MillProduct::forShop($shopId)
                        ->where('product_type', $line['product_type'])
                        ->where('pack_kg', $line['pack_kg'])
                        ->firstOrFail();
                }
                $count = (int) $line['pack_count'];
                if ($product->stock < $count) {
                    abort(422, 'Stoo haitoshi: '.$product->label().' (ipo '.$product->stock.')');
                }
                $unit = isset($line['unit_price']) ? (float) $line['unit_price'] : (float) $product->unit_price;
                $total = round($count * $unit, 2);

                $sale = MillPackSale::create([
                    'shop_id' => $shopId,
                    'customer_id' => null,
                    'mill_buyer_id' => $buyer?->id,
                    'buyer_name' => $buyer?->name ?? ($data['buyer_name'] ?? null),
                    'product_type' => $product->product_type,
                    'pack_kg' => $product->pack_kg,
                    'pack_count' => $count,
                    'unit_price' => $unit,
                    'total' => $total,
                    'payment_type' => $paymentType,
                    'credit_days' => $creditDays,
                    'due_date' => $due,
                    'amount_paid' => $paymentType === 'cash' ? $total : 0,
                    'status' => $paymentType === 'cash' ? 'paid' : 'open',
                    'customer_debt_id' => null,
                    'mill_buyer_debt_id' => null,
                    'product_id' => null,
                    'mill_product_id' => $product->id,
                    'notes' => $data['notes'] ?? null,
                    'created_by' => $request->user()->id,
                ]);

                $this->adjustStock($product, -$count, 'sale', $request->user()->id, 'sale-'.$sale->id);

                if ($paymentType === 'credit' && $buyer) {
                    $debt = MillBuyerDebt::create([
                        'shop_id' => $shopId,
                        'mill_buyer_id' => $buyer->id,
                        'mill_pack_sale_id' => $sale->id,
                        'amount' => $total,
                        'amount_paid' => 0,
                        'status' => 'open',
                        'credit_days' => $creditDays,
                        'due_date' => $due,
                        'note' => 'Mauzo '.$product->label().' x'.$count,
                    ]);
                    $sale->mill_buyer_debt_id = $debt->id;
                    $sale->save();
                    MillBuyerDebt::recomputeOpenBalance($buyer);
                }

                $created[] = $sale->fresh('buyer');
            }

            return $created;
        });

        $payload = collect($sales)->map->toApiArray()->values();

        return response()->json([
            'data' => $payload->count() === 1 ? $payload->first() : $payload,
        ], 201);
    }

    private function storeMillReceipt(Request $request, array $data, int $shopId): ?string
    {
        if ($request->hasFile('receipt')) {
            return $request->file('receipt')->store('mill-debt-payments/'.$shopId, 'public');
        }
        if (! empty($data['receipt_base64'])) {
            $raw = $data['receipt_base64'];
            if (str_contains($raw, ',')) {
                $raw = explode(',', $raw, 2)[1];
            }
            $bytes = base64_decode($raw, true);
            if ($bytes !== false && strlen($bytes) > 0 && strlen($bytes) <= 10 * 1024 * 1024) {
                $name = $data['receipt_filename'] ?? ('receipt-'.uniqid().'.jpg');
                $name = basename(preg_replace('/[^a-zA-Z0-9._-]/', '_', $name));
                $path = 'mill-debt-payments/'.$shopId.'/'.$name;
                Storage::disk('public')->put($path, $bytes);

                return $path;
            }
        }

        return null;
    }
}
