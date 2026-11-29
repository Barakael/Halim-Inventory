<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MillBatch extends Model
{
    protected $fillable = [
        'shop_id', 'mill_intake_id', 'maize_kg_used', 'sembe_kg', 'dona_kg', 'notes', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'maize_kg_used' => 'float',
            'sembe_kg' => 'float',
            'dona_kg' => 'float',
        ];
    }

    public function scopeForShop(Builder $query, int $shopId): Builder
    {
        return $query->where('shop_id', $shopId);
    }

    public function intake(): BelongsTo
    {
        return $this->belongsTo(MillIntake::class, 'mill_intake_id');
    }

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'mill_intake_id' => $this->mill_intake_id,
            'maize_kg_used' => (float) $this->maize_kg_used,
            'sembe_kg' => (float) $this->sembe_kg,
            'dona_kg' => (float) $this->dona_kg,
            'notes' => $this->notes,
            'created_at' => optional($this->created_at)?->toIso8601String(),
        ];
    }
}
