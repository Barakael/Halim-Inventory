<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MillStockMovement extends Model
{
    protected $fillable = [
        'shop_id', 'mill_product_id', 'type', 'quantity', 'stock_after',
        'reference', 'notes', 'created_by',
    ];

    public function product(): BelongsTo
    {
        return $this->belongsTo(MillProduct::class, 'mill_product_id');
    }

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'mill_product_id' => $this->mill_product_id,
            'product' => $this->relationLoaded('product') && $this->product
                ? $this->product->toApiArray()
                : null,
            'type' => $this->type,
            'quantity' => (int) $this->quantity,
            'stock_after' => (int) $this->stock_after,
            'reference' => $this->reference,
            'notes' => $this->notes,
            'created_at' => optional($this->created_at)?->toIso8601String(),
        ];
    }
}
