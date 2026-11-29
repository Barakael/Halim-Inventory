<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class MillIntake extends Model
{
    protected $fillable = [
        'shop_id', 'supplier_id', 'agent_name', 'maize_kg', 'unit_cost', 'total_cost',
        'payment_type', 'credit_days', 'due_date', 'amount_paid', 'status', 'notes', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'maize_kg' => 'float',
            'unit_cost' => 'float',
            'total_cost' => 'float',
            'amount_paid' => 'float',
            'due_date' => 'date',
        ];
    }

    public function scopeForShop(Builder $query, int $shopId): Builder
    {
        return $query->where('shop_id', $shopId);
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function batches(): HasMany
    {
        return $this->hasMany(MillBatch::class);
    }

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'supplier_id' => $this->supplier_id,
            'agent_name' => $this->agent_name ?: $this->supplier?->name,
            'maize_kg' => (float) $this->maize_kg,
            'unit_cost' => (float) $this->unit_cost,
            'total_cost' => (float) $this->total_cost,
            'payment_type' => $this->payment_type,
            'credit_days' => $this->credit_days,
            'due_date' => optional($this->due_date)?->format('Y-m-d'),
            'amount_paid' => (float) $this->amount_paid,
            'balance' => max(0, (float) $this->total_cost - (float) $this->amount_paid),
            'status' => $this->status,
            'notes' => $this->notes,
            'created_at' => optional($this->created_at)?->toIso8601String(),
        ];
    }
}
