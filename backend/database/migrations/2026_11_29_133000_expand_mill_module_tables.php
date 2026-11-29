<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('mill_buyers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('shop_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->string('phone')->nullable();
            $table->text('notes')->nullable();
            $table->decimal('open_debt_balance', 14, 2)->default(0);
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->index(['shop_id', 'name']);
        });

        Schema::create('mill_buyer_debts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('shop_id')->constrained()->cascadeOnDelete();
            $table->foreignId('mill_buyer_id')->constrained('mill_buyers')->cascadeOnDelete();
            $table->unsignedBigInteger('mill_pack_sale_id')->nullable();
            $table->decimal('amount', 14, 2);
            $table->decimal('amount_paid', 14, 2)->default(0);
            $table->string('status', 20)->default('open'); // open|paid
            $table->unsignedTinyInteger('credit_days')->nullable();
            $table->date('due_date')->nullable();
            $table->text('note')->nullable();
            $table->timestamps();
        });

        Schema::create('mill_buyer_debt_payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('shop_id')->constrained()->cascadeOnDelete();
            $table->foreignId('mill_buyer_debt_id')->constrained('mill_buyer_debts')->cascadeOnDelete();
            $table->decimal('amount', 14, 2);
            $table->string('payment_method', 50)->default('cash');
            $table->string('reference')->nullable();
            $table->text('note')->nullable();
            $table->string('receipt_path')->nullable();
            $table->timestamp('paid_at')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('mill_products', function (Blueprint $table) {
            $table->id();
            $table->foreignId('shop_id')->constrained()->cascadeOnDelete();
            $table->string('product_type', 20); // sembe|dona
            $table->unsignedSmallInteger('pack_kg'); // 5|10|25
            $table->unsignedInteger('stock')->default(0);
            $table->decimal('unit_price', 12, 2)->default(0);
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->unique(['shop_id', 'product_type', 'pack_kg']);
        });

        Schema::create('mill_stock_movements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('shop_id')->constrained()->cascadeOnDelete();
            $table->foreignId('mill_product_id')->constrained('mill_products')->cascadeOnDelete();
            $table->string('type', 30); // restock|adjust|sale|batch_in
            $table->integer('quantity'); // signed: +in / -out
            $table->unsignedInteger('stock_after')->default(0);
            $table->string('reference')->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::table('mill_pack_sales', function (Blueprint $table) {
            $table->foreignId('mill_buyer_id')->nullable()->after('customer_id')->constrained('mill_buyers')->nullOnDelete();
            $table->foreignId('mill_product_id')->nullable()->after('product_id')->constrained('mill_products')->nullOnDelete();
            $table->foreignId('mill_buyer_debt_id')->nullable()->after('customer_debt_id')->constrained('mill_buyer_debts')->nullOnDelete();
        });

        Schema::table('mill_buyer_debts', function (Blueprint $table) {
            $table->foreign('mill_pack_sale_id')->references('id')->on('mill_pack_sales')->nullOnDelete();
        });

        // Seed default pack SKUs for every shop that already has mill activity or any shop
        $shopIds = DB::table('shops')->pluck('id');
        $now = now();
        foreach ($shopIds as $shopId) {
            foreach (['sembe', 'dona'] as $type) {
                foreach ([5, 10, 25] as $kg) {
                    DB::table('mill_products')->insertOrIgnore([
                        'shop_id' => $shopId,
                        'product_type' => $type,
                        'pack_kg' => $kg,
                        'stock' => 0,
                        'unit_price' => 0,
                        'is_active' => true,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ]);
                }
            }
        }
    }

    public function down(): void
    {
        Schema::table('mill_pack_sales', function (Blueprint $table) {
            $table->dropConstrainedForeignId('mill_buyer_debt_id');
            $table->dropConstrainedForeignId('mill_product_id');
            $table->dropConstrainedForeignId('mill_buyer_id');
        });
        Schema::dropIfExists('mill_stock_movements');
        Schema::dropIfExists('mill_products');
        Schema::dropIfExists('mill_buyer_debt_payments');
        Schema::dropIfExists('mill_buyer_debts');
        Schema::dropIfExists('mill_buyers');
    }
};
