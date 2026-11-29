<?php

namespace App\Support;

use Carbon\Carbon;
use Illuminate\Validation\ValidationException;

final class CreditDays
{
    public const ALLOWED = [7, 10];

    public static function resolveDueDate(?int $creditDays, mixed $dueDate = null): ?string
    {
        if ($creditDays !== null) {
            if (! in_array($creditDays, self::ALLOWED, true)) {
                throw ValidationException::withMessages([
                    'credit_days' => 'Credit days must be 7 or 10.',
                ]);
            }

            return Carbon::today()->addDays($creditDays)->toDateString();
        }

        if ($dueDate) {
            return Carbon::parse($dueDate)->toDateString();
        }

        return null;
    }

    public static function requireForCredit(?int $creditDays): int
    {
        if ($creditDays === null || ! in_array($creditDays, self::ALLOWED, true)) {
            throw ValidationException::withMessages([
                'credit_days' => 'Select 7 or 10 days for credit.',
            ]);
        }

        return $creditDays;
    }
}
