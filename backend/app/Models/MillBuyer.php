<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class MillBuyer extends Model
{
    protected $fillable = [
        'shop_id', 'name', 'phone', 'notes', 'open_debt_balance', 'is_active',
    ];

    protected function casts(): array
    {
        return [
            'open_debt_balance' => 'float',
            'is_active' => 'boolean',
        ];
    }

    public function scopeForShop(Builder $query, int $shopId): Builder
    {
        return $query->where('shop_id', $shopId);
    }

    public function debts(): HasMany
    {
        return $this->hasMany(MillBuyerDebt::class);
    }

    public function sales(): HasMany
    {
        return $this->hasMany(MillPackSale::class);
    }

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'phone' => $this->phone,
            'notes' => $this->notes,
            'open_debt_balance' => (float) $this->open_debt_balance,
            'is_active' => (bool) $this->is_active,
            'created_at' => optional($this->created_at)?->toIso8601String(),
        ];
    }
}
