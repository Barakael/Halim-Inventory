<?php

namespace App\Console\Commands;

use App\Models\ReceiptPrintJob;
use Illuminate\Console\Command;

class PurgeReceiptPrintQueue extends Command
{
    protected $signature = 'receipts:purge-queue
                            {--hours=1 : Keep only jobs created within this many hours}
                            {--shop= : Optional shop id}';

    protected $description = 'Delete receipt print-queue jobs older than the retention window (default 1 hour)';

    public function handle(): int
    {
        $hours = max(1, (int) $this->option('hours'));
        $shop = $this->option('shop');
        $shopId = $shop !== null && $shop !== '' ? (int) $shop : null;

        $before = ReceiptPrintJob::query()
            ->when($shopId !== null, fn ($q) => $q->where('shop_id', $shopId))
            ->count();

        $deleted = ReceiptPrintJob::purgeOlderThanHours($hours, $shopId);

        $after = ReceiptPrintJob::query()
            ->when($shopId !== null, fn ($q) => $q->where('shop_id', $shopId))
            ->count();

        $this->info("Purged receipt print jobs older than {$hours}h.");
        $this->line("Before: {$before}");
        $this->line("Cleared: {$deleted}");
        $this->line("Retained: {$after}");

        return self::SUCCESS;
    }
}
