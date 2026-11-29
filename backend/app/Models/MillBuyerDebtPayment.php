<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MillBuyerDebtPayment extends Model
{
    protected $fillable = [
        'shop_id', 'mill_buyer_debt_id', 'amount', 'payment_method', 'reference',
        'note', 'receipt_path', 'paid_at', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'float',
            'paid_at' => 'datetime',
        ];
    }

    public function debt(): BelongsTo
    {
        return $this->belongsTo(MillBuyerDebt::class, 'mill_buyer_debt_id');
    }

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'amount' => (float) $this->amount,
            'payment_method' => $this->payment_method,
            'reference' => $this->reference,
            'note' => $this->note,
            'receipt_path' => $this->receipt_path,
            'paid_at' => optional($this->paid_at)?->toIso8601String(),
            'created_at' => optional($this->created_at)?->toIso8601String(),
        ];
    }
}
