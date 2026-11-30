<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\Purchase;
use App\Models\PurchaseItem;
use App\Models\PurchasePayment;
use App\Models\StockMovement;
use App\Models\Supplier;
use App\Services\PurchasePaymentService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class PurchaseController extends Controller
{
    public function __construct(private PurchasePaymentService $payments) {}

    public function index(Request $request)
    {
        $query = Purchase::forShop($request->user()->shop_id)
            ->with(['items', 'supplier', 'creator'])
            ->orderByDesc('purchased_at')
            ->orderByDesc('id');

        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }
        if ($request->filled('payment_status')) {
            $query->where('payment_status', $request->payment_status);
        }
        if ($request->filled('supplier_id')) {
            $query->where('supplier_id', $request->supplier_id);
        }
        if ($request->filled('search')) {
            $s = '%'.$request->search.'%';
            $query->where(function ($q) use ($s) {
                $q->where('reference', 'like', $s)
                    ->orWhere('notes', 'like', $s)
                    ->orWhere('delivered_by_name', 'like', $s)
                    ->orWhere('delivered_by_phone', 'like', $s)
                    ->orWhereHas('supplier', fn ($sq) => $sq->where('name', 'like', $s))
                    ->orWhereHas('items', fn ($iq) => $iq->where('product_name', 'like', $s));
            });
        }
        if ($request->filled('from') || $request->filled('startDate')) {
            $query->whereDate('purchased_at', '>=', $request->input('from', $request->input('startDate')));
        }
        if ($request->filled('to') || $request->filled('endDate')) {
            $query->whereDate('purchased_at', '<=', $request->input('to', $request->input('endDate')));
        }

        return response()->json([
            'data' => $query->limit(500)->get()->map->toApiArray(),
        ]);
    }

    public function show(Request $request, string $id)
    {
        $purchase = Purchase::forShop($request->user()->shop_id)
            ->with(['items', 'supplier', 'creator', 'payments.creator'])
            ->where('id', $id)
            ->firstOrFail();

        return response()->json($purchase->toApiArray());
    }

    public function store(Request $request)
    {
        $data = $this->validated($request);
        $user = $request->user();
        $shopId = $user->shop_id;

        $purchase = DB::transaction(function () use ($data, $user, $shopId, $request) {
            $supplierId = $this->resolveSupplierId($shopId, $data['supplier_id'] ?? null);
            [$subtotal, $lines, $sellByProduct] = $this->buildLines($shopId, $data['items']);

            $paymentType = $data['payment_type'] ?? 'credit';
            $initialPaid = isset($data['amount_paid']) ? (float) $data['amount_paid'] : null;
            if ($initialPaid === null) {
                $initialPaid = $paymentType === 'cash' ? $subtotal : 0.0;
            }
            $initialPaid = max(0, min($subtotal, $initialPaid));

            $purchase = Purchase::create([
                'shop_id' => $shopId,
                'supplier_id' => $supplierId,
                'created_by' => $user->id,
                'status' => ! empty($data['receive_now']) ? 'received' : 'draft',
                'payment_type' => $paymentType,
                'amount_paid' => 0,
                'payment_status' => 'unpaid',
                'reference' => $data['reference'] ?? null,
                'notes' => $data['notes'] ?? null,
                'delivered_by_name' => $data['delivered_by_name'] ?? null,
                'delivered_by_phone' => $data['delivered_by_phone'] ?? null,
                'subtotal' => $subtotal,
                'purchased_at' => $data['purchased_at'] ?? now()->toDateString(),
                'received_at' => ! empty($data['receive_now']) ? now() : null,
            ]);

            foreach ($lines as $line) {
                PurchaseItem::create([
                    'purchase_id' => $purchase->id,
                    ...$line,
                ]);
            }

            if ($initialPaid > 0) {
                PurchasePayment::create([
                    'shop_id' => $shopId,
                    'purchase_id' => $purchase->id,
                    'supplier_id' => $supplierId,
                    'amount' => $initialPaid,
                    'paid_at' => $data['purchased_at'] ?? now(),
                    'payment_method' => $data['payment_method'] ?? 'cash',
                    'reference' => $data['reference'] ?? null,
                    'notes' => $data['payment_notes'] ?? 'Malipo ya awali',
                    'receipt_path' => $this->storeInitialReceipt($request, $data, $shopId),
                    'created_by' => $user->id,
                ]);
            }

            $this->payments->recalculate($purchase);

            if ($purchase->status === 'received') {
                $this->applyStockIn($purchase->fresh(['items']), $user, $sellByProduct);
            }

            return $purchase->fresh(['items', 'supplier', 'creator', 'payments']);
        });

        return response()->json($purchase->toApiArray(), 201);
    }

    public function update(Request $request, string $id)
    {
        $purchase = Purchase::forShop($request->user()->shop_id)
            ->with('items')
            ->where('id', $id)
            ->firstOrFail();

        if ($purchase->status !== 'draft') {
            return response()->json(['message' => 'Only draft purchases can be edited.'], 422);
        }

        $data = $this->validated($request, updating: true);
        $shopId = $request->user()->shop_id;

        $purchase = DB::transaction(function () use ($purchase, $data, $shopId, $request) {
            if (array_key_exists('supplier_id', $data)) {
                $purchase->supplier_id = $this->resolveSupplierId($shopId, $data['supplier_id']);
            }
            if (array_key_exists('reference', $data)) {
                $purchase->reference = $data['reference'];
            }
            if (array_key_exists('notes', $data)) {
                $purchase->notes = $data['notes'];
            }
            if (array_key_exists('purchased_at', $data)) {
                $purchase->purchased_at = $data['purchased_at'];
            }
            if (array_key_exists('delivered_by_name', $data)) {
                $purchase->delivered_by_name = $data['delivered_by_name'];
            }
            if (array_key_exists('delivered_by_phone', $data)) {
                $purchase->delivered_by_phone = $data['delivered_by_phone'];
            }
            if (array_key_exists('payment_type', $data)) {
                $purchase->payment_type = $data['payment_type'];
            }

            $sellByProduct = [];
            if (! empty($data['items'])) {
                $purchase->items()->delete();
                [$subtotal, $lines, $sellByProduct] = $this->buildLines($shopId, $data['items']);
                $purchase->subtotal = $subtotal;
                foreach ($lines as $line) {
                    PurchaseItem::create(['purchase_id' => $purchase->id, ...$line]);
                }
            }

            if (! empty($data['receive_now'])) {
                $purchase->status = 'received';
                $purchase->received_at = now();
                $purchase->save();
                $this->applyStockIn($purchase->fresh(['items']), $request->user(), $sellByProduct);
            } else {
                $purchase->save();
            }

            $this->payments->recalculate($purchase);

            return $purchase->fresh(['items', 'supplier', 'creator', 'payments']);
        });

        return response()->json($purchase->toApiArray());
    }

    public function receive(Request $request, string $id)
    {
        $purchase = Purchase::forShop($request->user()->shop_id)
            ->with('items')
            ->where('id', $id)
            ->firstOrFail();

        if ($purchase->status !== 'draft') {
            return response()->json(['message' => 'Only draft purchases can be received.'], 422);
        }

        DB::transaction(function () use ($purchase, $request) {
            $purchase->status = 'received';
            $purchase->received_at = now();
            $purchase->save();
            $this->applyStockIn($purchase, $request->user());
        });

        return response()->json($purchase->fresh(['items', 'supplier', 'creator', 'payments'])->toApiArray());
    }

    public function cancel(Request $request, string $id)
    {
        $purchase = Purchase::forShop($request->user()->shop_id)->where('id', $id)->firstOrFail();

        if ($purchase->status === 'received') {
            return response()->json(['message' => 'Received purchases cannot be cancelled.'], 422);
        }

        $purchase->status = 'cancelled';
        $purchase->save();

        return response()->json($purchase->load(['items', 'supplier', 'creator', 'payments'])->toApiArray());
    }

    private function validated(Request $request, bool $updating = false): array
    {
        // Multipart FormData may send items as a JSON string
        if (is_string($request->input('items'))) {
            $decoded = json_decode($request->input('items'), true);
            if (is_array($decoded)) {
                $request->merge(['items' => $decoded]);
            }
        }
        foreach (['receive_now'] as $boolKey) {
            if ($request->has($boolKey) && is_string($request->input($boolKey))) {
                $request->merge([
                    $boolKey => filter_var($request->input($boolKey), FILTER_VALIDATE_BOOLEAN),
                ]);
            }
        }

        return $request->validate([
            'supplier_id' => 'nullable',
            'reference' => 'nullable|string|max:255',
            'notes' => 'nullable|string',
            'purchased_at' => 'nullable|date',
            'receive_now' => 'nullable|boolean',
            'payment_type' => 'nullable|in:cash,credit,partial',
            'payment_method' => 'nullable|string|max:100',
            'amount_paid' => 'nullable|numeric|min:0',
            'payment_notes' => 'nullable|string',
            'delivered_by_name' => 'nullable|string|max:255',
            'delivered_by_phone' => 'nullable|string|max:50',
            'receipt' => 'nullable|file|mimes:jpg,jpeg,png,webp,pdf|max:10240',
            'receipt_base64' => 'nullable|string',
            'receipt_filename' => 'nullable|string|max:255',
            'items' => ($updating ? 'sometimes|' : '').'required|array|min:1',
            'items.*.product_id' => 'required',
            'items.*.quantity' => 'required|integer|min:1',
            'items.*.unit_cost' => 'nullable|numeric|min:0',
            'items.*.unit_price' => 'nullable|numeric|min:0',
            'items.*.sell_price' => 'nullable|numeric|min:0',
        ]);
    }

    private function storeInitialReceipt(Request $request, array $data, int $shopId): ?string
    {
        if ($request->hasFile('receipt')) {
            return $request->file('receipt')->store('purchase-payments/'.$shopId, 'public');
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
                $path = 'purchase-payments/'.$shopId.'/'.$name;
                Storage::disk('public')->put($path, $bytes);

                return $path;
            }
        }

        return null;
    }

    private function resolveSupplierId(int $shopId, mixed $id): ?int
    {
        if ($id === null || $id === '') {
            return null;
        }

        return Supplier::forShop($shopId)->where('id', $id)->value('id');
    }

    /** @return array{0: float, 1: list<array>, 2: array<int, float>} */
    private function buildLines(int $shopId, array $items): array
    {
        $subtotal = 0.0;
        $lines = [];
        $sellByProduct = [];

        foreach ($items as $item) {
            $product = Product::forShop($shopId)
                ->where(function ($q) use ($item) {
                    $q->where('id', $item['product_id'])
                        ->orWhere('legacy_id', (string) $item['product_id']);
                })
                ->first();

            if (! $product) {
                abort(422, 'Product not found: '.$item['product_id']);
            }

            $qty = (int) $item['quantity'];
            $unitCost = isset($item['unit_cost']) ? (float) $item['unit_cost'] : (float) $product->cost_price;
            $lineTotal = $qty * $unitCost;
            $subtotal += $lineTotal;

            $sell = $item['unit_price'] ?? $item['sell_price'] ?? null;
            if ($sell !== null && $sell !== '') {
                $sellByProduct[(int) $product->id] = (float) $sell;
            }

            $lines[] = [
                'product_id' => $product->id,
                'product_name' => $product->name,
                'quantity' => $qty,
                'unit_cost' => $unitCost,
                'line_total' => $lineTotal,
            ];
        }

        return [$subtotal, $lines, $sellByProduct];
    }

    private function applyStockIn(Purchase $purchase, $user, array $sellByProduct = []): void
    {
        foreach ($purchase->items as $item) {
            if (! $item->product_id) {
                continue;
            }
            $product = Product::forShop($purchase->shop_id)->where('id', $item->product_id)->lockForUpdate()->first();
            if (! $product) {
                continue;
            }
            $product->increment('stock', $item->quantity);
            $dirty = false;
            if ($item->unit_cost > 0) {
                $product->cost_price = $item->unit_cost;
                $dirty = true;
            }
            if (array_key_exists((int) $product->id, $sellByProduct)) {
                $product->price = (float) $sellByProduct[(int) $product->id];
                $dirty = true;
            }
            if ($dirty) {
                $product->save();
            }

            StockMovement::create([
                'shop_id' => $purchase->shop_id,
                'product_id' => $product->id,
                'branch_id' => $user->branch_id,
                'quantity' => $item->quantity,
                'type' => 'in',
                'cost_price' => $item->unit_cost,
                'notes' => 'Purchase #'.$purchase->id.($purchase->reference ? ' '.$purchase->reference : ''),
                'created_by' => $user->id,
            ]);
        }
    }
}
