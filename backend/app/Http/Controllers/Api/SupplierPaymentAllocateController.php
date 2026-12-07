<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Purchase;
use App\Models\PurchasePayment;
use App\Models\Supplier;
use App\Services\PurchasePaymentService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Allocate a supplier-level payment across open credit purchases (FIFO),
 * with optional receipt — used by Wasambazaji "Lipa".
 */
class SupplierPaymentAllocateController extends Controller
{
    public function __construct(private PurchasePaymentService $payments) {}

    public function store(Request $request)
    {
        $data = $request->validate([
            'supplier_id' => 'required',
            'amount' => 'required|numeric|min:0.01',
            'payment_method' => 'nullable|string|max:50',
            'reference' => 'nullable|string|max:100',
            'notes' => 'nullable|string|max:500',
            'receipt' => 'nullable|file|max:10240',
            'receipt_base64' => 'nullable|string',
            'receipt_filename' => 'nullable|string|max:255',
        ]);

        $shopId = $request->user()->shop_id;
        $supplier = Supplier::forShop($shopId)
            ->where(function ($q) use ($data) {
                $q->where('id', $data['supplier_id'])
                    ->orWhere('legacy_id', (string) $data['supplier_id']);
            })
            ->firstOrFail();

        $amountLeft = (float) $data['amount'];
        $wantsReceipt = $request->hasFile('receipt') || ! empty($data['receipt_base64']);

        $result = DB::transaction(function () use ($request, $data, $shopId, $supplier, &$amountLeft, $wantsReceipt) {
            $purchases = Purchase::forShop($shopId)
                ->where('supplier_id', $supplier->id)
                ->where('status', '!=', 'cancelled')
                ->whereRaw('COALESCE(subtotal, 0) - COALESCE(amount_paid, 0) > 0.009')
                ->orderBy('purchased_at')
                ->orderBy('id')
                ->lockForUpdate()
                ->get();

            if ($purchases->isEmpty()) {
                return null;
            }

            $receiptPath = $this->storeReceipt($request, $data, $shopId);
            if ($wantsReceipt && ! $receiptPath) {
                abort(422, 'Risiti haikuhifadhiwa. Tumia picha au PDF isiyozidi 10MB.');
            }

            $applied = [];
            foreach ($purchases as $purchase) {
                if ($amountLeft < 0.01) {
                    break;
                }
                $owed = max(0, (float) $purchase->subtotal - (float) $purchase->amount_paid);
                if ($owed < 0.01) {
                    continue;
                }
                $pay = min($owed, $amountLeft);
                $payment = PurchasePayment::create([
                    'shop_id' => $shopId,
                    'purchase_id' => $purchase->id,
                    'supplier_id' => $supplier->id,
                    'amount' => $pay,
                    'payment_method' => $data['payment_method'] ?? 'cash',
                    'reference' => $data['reference'] ?? null,
                    'notes' => $data['notes'] ?? null,
                    'receipt_path' => $receiptPath,
                    'paid_at' => now()->toDateString(),
                    'created_by' => $request->user()->id,
                ]);
                $this->payments->recalculate($purchase);
                $amountLeft -= $pay;
                $applied[] = $payment->id;
            }

            if (empty($applied)) {
                return null;
            }

            $openDebt = Purchase::forShop($shopId)
                ->where('supplier_id', $supplier->id)
                ->where('status', '!=', 'cancelled')
                ->get()
                ->sum(fn (Purchase $p) => max(0, (float) $p->subtotal - (float) $p->amount_paid));

            return [
                'applied_payment_ids' => $applied,
                'remaining_unallocated' => round(max(0, $amountLeft), 2),
                'new_balance' => round($openDebt, 2),
            ];
        });

        if ($result === null) {
            return response()->json([
                'success' => false,
                'message' => 'Hakuna manunuzi yenye deni kwa msambazaji huyu.',
            ], 422);
        }

        return response()->json([
            'success' => true,
            'data' => $result,
            'message' => 'Malipo yamewekwa kwenye manunuzi',
        ]);
    }

    private function storeReceipt(Request $request, array $data, int $shopId): ?string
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
}
