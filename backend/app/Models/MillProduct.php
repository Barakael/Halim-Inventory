<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class MillProduct extends Model
{
    protected $fillable = [
        'shop_id', 'product_type', 'pack_kg', 'stock', 'unit_price', 'is_active',
    ];

    protected function casts(): array
    {
        return [
            'unit_price' => 'float',
            'is_active' => 'boolean',
        ];
    }

    public function scopeForShop(Builder $query, int $shopId): Builder
    {
        return $query->where('shop_id', $shopId);
    }

    public function movements(): HasMany
    {
        return $this->hasMany(MillStockMovement::class);
    }

    public function label(): string
    {
        return ucfirst($this->product_type).' '.$this->pack_kg.'kg';
    }

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'product_type' => $this->product_type,
            'pack_kg' => (int) $this->pack_kg,
            'stock' => (int) $this->stock,
            'unit_price' => (float) $this->unit_price,
            'is_active' => (bool) $this->is_active,
            'label' => $this->label(),
        ];
    }
}
