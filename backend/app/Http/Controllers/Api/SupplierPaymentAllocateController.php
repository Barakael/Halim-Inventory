<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Purchase;
use App\Models\PurchasePayment;
use App\Models\Supplier;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Allocate a supplier-level payment across open credit purchases (FIFO),
 * with optional receipt — used by Wasambazaji "Lipa".
 */
class SupplierPaymentAllocateController extends Controller
{
    public function store(Request $request)
    {
        $data = $request->validate([
            'supplier_id' => 'required',
            'amount' => 'required|numeric|min:0.01',
            'payment_method' => 'nullable|string|max:50',
            'reference' => 'nullable|string|max:100',
            'notes' => 'nullable|string|max:500',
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
        $receiptPath = $this->storeReceipt($request, $data, $shopId);

        $result = DB::transaction(function () use ($request, $data, $shopId, $supplier, &$amountLeft, $receiptPath) {
            $purchases = Purchase::forShop($shopId)
                ->where('supplier_id', $supplier->id)
                ->whereIn('payment_status', ['unpaid', 'partial'])
                ->orderBy('purchased_at')
                ->orderBy('id')
                ->lockForUpdate()
                ->get();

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
                $purchase->amount_paid = (float) $purchase->amount_paid + $pay;
                if ($purchase->amount_paid + 0.009 >= (float) $purchase->subtotal) {
                    $purchase->payment_status = 'paid';
                    $purchase->amount_paid = (float) $purchase->subtotal;
                } else {
                    $purchase->payment_status = 'partial';
                }
                $purchase->save();
                $amountLeft -= $pay;
                $applied[] = $payment->id;
            }

            if (empty($applied)) {
                abort(422, 'Hakuna manunuzi yenye deni kwa msambazaji huyu.');
            }

            $openDebt = Purchase::forShop($shopId)
                ->where('supplier_id', $supplier->id)
                ->get()
                ->sum(fn (Purchase $p) => max(0, (float) $p->subtotal - (float) $p->amount_paid));

            return [
                'applied_payment_ids' => $applied,
                'remaining_unallocated' => round(max(0, $amountLeft), 2),
                'new_balance' => round($openDebt, 2),
            ];
        });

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
