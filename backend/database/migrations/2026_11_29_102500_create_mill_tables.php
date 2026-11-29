<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('mill_intakes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('shop_id')->constrained()->cascadeOnDelete();
            $table->foreignId('supplier_id')->nullable()->constrained()->nullOnDelete();
            $table->string('agent_name')->nullable();
            $table->decimal('maize_kg', 12, 2);
            $table->decimal('unit_cost', 12, 2)->default(0);
            $table->decimal('total_cost', 14, 2)->default(0);
            $table->string('payment_type', 20)->default('cash'); // cash|credit
            $table->unsignedTinyInteger('credit_days')->nullable();
            $table->date('due_date')->nullable();
            $table->decimal('amount_paid', 14, 2)->default(0);
            $table->string('status', 20)->default('open'); // open|paid
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('mill_batches', function (Blueprint $table) {
            $table->id();
            $table->foreignId('shop_id')->constrained()->cascadeOnDelete();
            $table->foreignId('mill_intake_id')->nullable()->constrained('mill_intakes')->nullOnDelete();
            $table->decimal('maize_kg_used', 12, 2);
            $table->decimal('sembe_kg', 12, 2)->default(0);
            $table->decimal('dona_kg', 12, 2)->default(0);
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('mill_pack_sales', function (Blueprint $table) {
            $table->id();
            $table->foreignId('shop_id')->constrained()->cascadeOnDelete();
            $table->foreignId('customer_id')->nullable()->constrained()->nullOnDelete();
            $table->string('buyer_name')->nullable();
            $table->string('product_type', 20); // sembe|dona
            $table->unsignedSmallInteger('pack_kg'); // 5|10|25
            $table->unsignedInteger('pack_count');
            $table->decimal('unit_price', 12, 2);
            $table->decimal('total', 14, 2);
            $table->string('payment_type', 20)->default('cash');
            $table->unsignedTinyInteger('credit_days')->nullable();
            $table->date('due_date')->nullable();
            $table->decimal('amount_paid', 14, 2)->default(0);
            $table->string('status', 20)->default('paid');
            $table->foreignId('customer_debt_id')->nullable()->constrained('customer_debts')->nullOnDelete();
            $table->foreignId('product_id')->nullable()->constrained()->nullOnDelete();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('mill_pack_sales');
        Schema::dropIfExists('mill_batches');
        Schema::dropIfExists('mill_intakes');
    }
};
