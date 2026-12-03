<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table) {
            $table->decimal('wholesale_price', 15, 2)->default(0)->after('cost_price');
        });

        // Historical cost_price was bei ya jumla — preserve it, then clear buying.
        DB::table('products')->update([
            'wholesale_price' => DB::raw('cost_price'),
            'cost_price' => 0,
        ]);
    }

    public function down(): void
    {
        // Restore jumla values back into cost_price before dropping the column.
        DB::table('products')->update([
            'cost_price' => DB::raw('wholesale_price'),
        ]);

        Schema::table('products', function (Blueprint $table) {
            $table->dropColumn('wholesale_price');
        });
    }
};
