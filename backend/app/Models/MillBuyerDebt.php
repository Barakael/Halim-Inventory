<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class MillBuyerDebt extends Model
{
    protected $fillable = [
        'shop_id', 'mill_buyer_id', 'mill_pack_sale_id', 'amount', 'amount_paid',
        'status', 'credit_days', 'due_date', 'note',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'float',
            'amount_paid' => 'float',
            'due_date' => 'date',
        ];
    }

    public function scopeForShop(Builder $query, int $shopId): Builder
    {
        return $query->where('shop_id', $shopId);
    }

    public function buyer(): BelongsTo
    {
        return $this->belongsTo(MillBuyer::class, 'mill_buyer_id');
    }

    public function payments(): HasMany
    {
        return $this->hasMany(MillBuyerDebtPayment::class);
    }

    public function balance(): float
    {
        return max(0, (float) $this->amount - (float) $this->amount_paid);
    }

    public static function recomputeOpenBalance(?MillBuyer $buyer): void
    {
        if (! $buyer) {
            return;
        }
        $open = static::where('mill_buyer_id', $buyer->id)
            ->where('status', 'open')
            ->get()
            ->sum(fn (self $d) => $d->balance());
        $buyer->open_debt_balance = $open;
        $buyer->save();
    }

    public function toApiArray(): array
    {
        return [
            'id' => $this->id,
            'mill_buyer_id' => $this->mill_buyer_id,
            'buyer' => $this->relationLoaded('buyer') && $this->buyer
                ? ['id' => $this->buyer->id, 'name' => $this->buyer->name, 'phone' => $this->buyer->phone]
                : null,
            'amount' => (float) $this->amount,
            'amount_paid' => (float) $this->amount_paid,
            'balance' => $this->balance(),
            'status' => $this->status,
            'credit_days' => $this->credit_days,
            'due_date' => optional($this->due_date)?->format('Y-m-d'),
            'note' => $this->note,
            'created_at' => optional($this->created_at)?->toIso8601String(),
            'payments' => $this->relationLoaded('payments')
                ? $this->payments->map->toApiArray()->values()->all()
                : [],
        ];
    }
}
