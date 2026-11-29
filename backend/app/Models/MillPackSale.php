<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MillPackSale extends Model
{
    protected $fillable = [
        'shop_id', 'customer_id', 'mill_buyer_id', 'buyer_name', 'product_type', 'pack_kg', 'pack_count',
        'unit_price', 'total', 'payment_type', 'credit_days', 'due_date', 'amount_paid',
        'status', 'customer_debt_id', 'mill_buyer_debt_id', 'product_id', 'mill_product_id',
        'notes', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'unit_price' => 'float',
            'total' => 'float',
            'amount_paid' => 'float',
            'due_date' => 'date',
        ];
    }

    public function scopeForShop(Builder $query, int $shopId): Builder
    {
        return $query->where('shop_id', $shopId);
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function buyer(): BelongsTo
    {
        return $this->belongsTo(MillBuyer::class, 'mill_buyer_id');
    }

    public function millProduct(): BelongsTo
    {
        return $this->belongsTo(MillProduct::class, 'mill_product_id');
    }

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'mill_buyer_id' => $this->mill_buyer_id,
            'buyer_name' => $this->buyer_name ?: $this->buyer?->name,
            'product_type' => $this->product_type,
            'pack_kg' => (int) $this->pack_kg,
            'pack_count' => (int) $this->pack_count,
            'unit_price' => (float) $this->unit_price,
            'total' => (float) $this->total,
            'payment_type' => $this->payment_type,
            'credit_days' => $this->credit_days,
            'due_date' => optional($this->due_date)?->format('Y-m-d'),
            'amount_paid' => (float) $this->amount_paid,
            'status' => $this->status,
            'mill_product_id' => $this->mill_product_id,
            'created_at' => optional($this->created_at)?->toIso8601String(),
        ];
    }
}
