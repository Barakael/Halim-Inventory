<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\BranchController;
use App\Http\Controllers\Api\CategoryController;
use App\Http\Controllers\Api\CustomerController;
use App\Http\Controllers\Api\DashboardController;
use App\Http\Controllers\Api\DebtController;
use App\Http\Controllers\Api\ProductController;
use App\Http\Controllers\Api\CashflowController;
use App\Http\Controllers\Api\MediaController;
use App\Http\Controllers\Api\MillController;
use App\Http\Controllers\Api\ReceiptPrintJobController;
use App\Http\Controllers\Api\PurchaseController;
use App\Http\Controllers\Api\PurchasePaymentController;
use App\Http\Controllers\Api\SaleController;
use App\Http\Controllers\Api\SettingsController;
use App\Http\Controllers\Api\StaffController;
use App\Http\Controllers\Api\StockController;
use App\Http\Controllers\Api\SubscriptionController;
use App\Http\Controllers\Api\SupplierController;
use App\Http\Controllers\Api\SupplierPaymentAllocateController;
use App\Http\Controllers\Api\SupplierStatementController;
use App\Http\Middleware\EnsureShopActive;
use Illuminate\Support\Facades\Broadcast;
use Illuminate\Support\Facades\Route;

Route::post('/login', [AuthController::class, 'login']);

Broadcast::routes(['middleware' => ['auth:sanctum']]);

Route::middleware(['auth:sanctum', EnsureShopActive::class])->group(function () {
    Route::get('/me', [AuthController::class, 'me']);
    Route::get('/realtime-config', [AuthController::class, 'realtimeConfig']);
    Route::post('/logout', [AuthController::class, 'logout']);

    Route::get('/dashboard', [DashboardController::class, 'index']);
    Route::get('/dashboard/super', [DashboardController::class, 'superAdmin']);

    Route::get('/receipt-jobs', [ReceiptPrintJobController::class, 'index']);
    Route::get('/receipt-jobs/{id}', [ReceiptPrintJobController::class, 'show']);
    Route::post('/receipt-jobs/{id}/printed', [ReceiptPrintJobController::class, 'markPrinted']);

    Route::get('/products', [ProductController::class, 'index']);
    Route::post('/products', [ProductController::class, 'store']);
    Route::get('/products/{id}', [ProductController::class, 'show']);
    Route::put('/products/{id}', [ProductController::class, 'update']);
    Route::delete('/products/{id}', [ProductController::class, 'destroy']);
    Route::post('/products/{id}/image', [ProductController::class, 'uploadImage']);

    Route::get('/media/{folder}/{a}/{b?}', [MediaController::class, 'show'])
        ->where('folder', 'products|purchase-payments|debt-payments');

    Route::get('/categories', [CategoryController::class, 'index']);
    Route::post('/categories', [CategoryController::class, 'store']);
    Route::delete('/categories/{id}', [CategoryController::class, 'destroy']);

    Route::get('/customers', [CustomerController::class, 'index']);
    Route::get('/customers/{id}', [CustomerController::class, 'show']);
    Route::post('/customers', [CustomerController::class, 'store']);
    Route::put('/customers/{id}', [CustomerController::class, 'update']);
    Route::delete('/customers/{id}', [CustomerController::class, 'destroy']);
    Route::post('/customers/{id}/loyalty/refresh', [CustomerController::class, 'refreshLoyalty']);

    Route::get('/debts', [DebtController::class, 'index']);
    Route::get('/debts/summary', [DebtController::class, 'summary']);
    Route::get('/debts/statement', [DebtController::class, 'statement']);
    Route::post('/debts', [DebtController::class, 'store']);
    Route::get('/debts/{id}/payments', [DebtController::class, 'payments']);
    Route::post('/debts/{id}/payments', [DebtController::class, 'pay']);
    // POST accepted for multipart receipt replace (PHP often skips multipart on PUT)
    Route::match(['put', 'post'], '/debts/{id}/payments/{paymentId}', [DebtController::class, 'updatePayment']);
    Route::post('/debts/{id}/write-off', [DebtController::class, 'writeOff']);

    Route::get('/sales', [SaleController::class, 'index']);
    Route::get('/sales/{id}', [SaleController::class, 'show']);
    Route::post('/sales', [SaleController::class, 'store']);

    Route::get('/stock', [StockController::class, 'index']);
    Route::post('/stock/in', [StockController::class, 'stockIn']);
    Route::post('/stock/adjust', [StockController::class, 'adjust']);

    Route::get('/suppliers', [SupplierController::class, 'index']);
    Route::post('/suppliers', [SupplierController::class, 'store']);
    Route::put('/suppliers/{id}', [SupplierController::class, 'update']);
    Route::delete('/suppliers/{id}', [SupplierController::class, 'destroy']);
    Route::post('/suppliers/payments', [SupplierPaymentAllocateController::class, 'store']);
    Route::get('/suppliers/{id}/statement', [SupplierStatementController::class, 'show']);
    Route::get('/suppliers/{id}/statement.pdf', [SupplierStatementController::class, 'pdf']);

    Route::get('/purchases', [PurchaseController::class, 'index']);
    Route::post('/purchases', [PurchaseController::class, 'store']);
    Route::get('/purchases/{id}', [PurchaseController::class, 'show']);
    Route::put('/purchases/{id}', [PurchaseController::class, 'update']);
    Route::post('/purchases/{id}/receive', [PurchaseController::class, 'receive']);
    Route::post('/purchases/{id}/cancel', [PurchaseController::class, 'cancel']);
    Route::get('/purchases/{id}/payments', [PurchasePaymentController::class, 'index']);
    Route::post('/purchases/{id}/payments', [PurchasePaymentController::class, 'store']);
    // POST accepted for multipart receipt replace (PHP often skips multipart on PUT)
    Route::match(['put', 'post'], '/purchases/{id}/payments/{paymentId}', [PurchasePaymentController::class, 'update']);
    Route::delete('/purchases/{id}/payments/{paymentId}', [PurchasePaymentController::class, 'destroy']);

    Route::get('/cashflow/summary', [CashflowController::class, 'summary']);

    Route::get('/branches', [BranchController::class, 'index']);
    Route::post('/branches', [BranchController::class, 'store']);
    Route::put('/branches/{id}', [BranchController::class, 'update']);
    Route::delete('/branches/{id}', [BranchController::class, 'destroy']);

    Route::get('/staff', [StaffController::class, 'index']);
    Route::post('/staff', [StaffController::class, 'store']);
    Route::put('/staff/{id}', [StaffController::class, 'update']);
    Route::delete('/staff/{id}', [StaffController::class, 'destroy']);

    Route::get('/settings', [SettingsController::class, 'show']);
    Route::put('/settings', [SettingsController::class, 'update']);

    Route::get('/mill/dashboard', [MillController::class, 'dashboard']);
    Route::get('/mill/intakes', [MillController::class, 'intakes']);
    Route::post('/mill/intakes', [MillController::class, 'storeIntake']);
    Route::get('/mill/batches', [MillController::class, 'batches']);
    Route::post('/mill/batches', [MillController::class, 'storeBatch']);
    Route::get('/mill/products', [MillController::class, 'products']);
    Route::post('/mill/products/restock', [MillController::class, 'restock']);
    Route::post('/mill/products/adjust', [MillController::class, 'adjustStockEndpoint']);
    Route::get('/mill/stock-movements', [MillController::class, 'stockMovements']);
    Route::get('/mill/buyers', [MillController::class, 'buyers']);
    Route::post('/mill/buyers', [MillController::class, 'storeBuyer']);
    Route::put('/mill/buyers/{id}', [MillController::class, 'updateBuyer']);
    Route::get('/mill/debts', [MillController::class, 'debts']);
    Route::post('/mill/debts/{id}/pay', [MillController::class, 'payDebt']);
    Route::get('/mill/pack-sales', [MillController::class, 'packSales']);
    Route::post('/mill/pack-sales', [MillController::class, 'storePackSale']);

    Route::get('/subscriptions', [SubscriptionController::class, 'index']);
    Route::get('/subscription-payments', [SubscriptionController::class, 'payments']);
});
