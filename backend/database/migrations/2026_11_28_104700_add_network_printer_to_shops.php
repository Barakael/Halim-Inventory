<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('shops', function (Blueprint $table) {
            $table->string('network_printer_host', 64)->nullable()->after('skip_builtin_printer');
            $table->unsignedSmallInteger('network_printer_port')->default(9100)->after('network_printer_host');
        });
    }

    public function down(): void
    {
        Schema::table('shops', function (Blueprint $table) {
            $table->dropColumn(['network_printer_host', 'network_printer_port']);
        });
    }
};
