<?php

namespace App\Support;

use Carbon\Carbon;

/**
 * Shop calendar days in East Africa Time.
 * DB timestamps stay UTC (APP_TIMEZONE=UTC); convert bounds before querying.
 */
class BusinessTime
{
    public const TIMEZONE = 'Africa/Dar_es_Salaam';

    public static function now(): Carbon
    {
        return Carbon::now(self::TIMEZONE);
    }

    public static function today(): Carbon
    {
        return self::now()->copy()->startOfDay();
    }

    /**
     * @return array{0: Carbon, 1: Carbon} UTC instants [start, end] inclusive for the local calendar day
     */
    public static function dayRange(?Carbon $localDay = null): array
    {
        $day = $localDay
            ? $localDay->copy()->timezone(self::TIMEZONE)->startOfDay()
            : self::today();

        return [
            $day->copy()->utc(),
            $day->copy()->endOfDay()->utc(),
        ];
    }

    public static function parseLocalDate(string $ymd): Carbon
    {
        return Carbon::parse($ymd, self::TIMEZONE)->startOfDay();
    }
}
