/**
 * DUKA JUMLA - Main Application JavaScript
 * Handles all frontend functionality
 */

// Global state
let currentUser = null;
let currentPage = 'dashboard';
let cart = [];
let products = [];
let categories = [];
let customers = [];
let suppliers = [];
let branches = [];

// Store original unfiltered data for search
let allProducts = [];
let allSuppliers = [];
let allCustomers = [];
let allUsers = [];
let allPurchases = [];
let allSales = [];
let allCategories = [];
let allStock = [];
let allExpenses = [];

// Pagination state
let salesCurrentPage = 1;
let salesTotalPages = 1;
let purchasesCurrentPage = 1;
let purchasesTotalPages = 1;
let productsCurrentPage = 1;
let stockCurrentPage = 1;
let categoriesCurrentPage = 1;
let customersCurrentPage = 1;
const PAGE_LIMIT = 10;
const PRODUCTS_PAGE_LIMIT = 10;
const STOCK_PAGE_LIMIT = 10;
const CATEGORIES_PAGE_LIMIT = 10;
const CUSTOMERS_PAGE_LIMIT = 10;

/** Server clock (EAT) — do not trust the PC for “leo” / date filters. */
const BUSINESS_TZ = 'Africa/Dar_es_Salaam';
let serverTimeCache = {
    timezone: BUSINESS_TZ,
    business_date: null,
    now_eat: null,
    now_utc: null,
    fetchedAtMs: 0,
};

// Pagination callback registry — avoids embedding function source in onclick attributes
const _paginationCallbacks = {};

function renderPagination(containerId, currentPg, totalPgs, onPageChange) {
    const container = document.getElementById(containerId);
    if (!container) return;
    if (totalPgs <= 1) { container.innerHTML = ''; return; }
    // Store callback by container id so onclick can retrieve it cleanly
    _paginationCallbacks[containerId] = onPageChange;
    const prevDisabled = currentPg <= 1 ? 'disabled' : '';
    const nextDisabled = currentPg >= totalPgs ? 'disabled' : '';
    container.innerHTML = `
        <nav aria-label="Pagination">
            <ul class="pagination pagination-sm mb-0">
                <li class="page-item ${prevDisabled}">
                    <button class="page-link" onclick="_paginationCallbacks['${containerId}'](${currentPg - 1})" ${prevDisabled}>
                        <i class="bi bi-chevron-left"></i> Nyuma
                    </button>
                </li>
                <li class="page-item disabled">
                    <span class="page-link">Ukurasa ${currentPg} / ${totalPgs}</span>
                </li>
                <li class="page-item ${nextDisabled}">
                    <button class="page-link" onclick="_paginationCallbacks['${containerId}'](${currentPg + 1})" ${nextDisabled}>
                        Mbele <i class="bi bi-chevron-right"></i>
                    </button>
                </li>
            </ul>
        </nav>`;
}

// Minimal Bootstrap Modal fallback so system works even if
// Bootstrap JS CDN is not available (e.g. fully offline use).
if (typeof window !== 'undefined' && typeof window.bootstrap === 'undefined') {
    window.bootstrap = {
        Modal: class {
            constructor(element, options = {}) {
                this._element = element;
            }
            show() {
                if (this._element) {
                    this._element.classList.add('show');
                    this._element.style.display = 'block';
                }
            }
            hide() {
                if (this._element) {
                    this._element.classList.remove('show');
                    this._element.style.display = 'none';
                }
            }
            static getInstance(element) {
                return new this(element);
            }
        }
    };
}

// Delete confirmation state
let pendingDeleteAction = null;

// API Helper
async function api(endpoint, options = {}) {
    try {
        const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
        const response = await fetch(endpoint, {
            credentials: 'same-origin',
            ...options,
            headers: {
                ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
                'Accept': 'application/json',
                ...options.headers
            }
        });
        const contentType = response.headers.get('content-type') || '';
        if (response.status === 401) {
            if (!window.location.pathname.startsWith('/login')) {
                window.location.replace('/login?reason=session-expired');
            }
            return { success: false, message: 'Unauthorized', unauthorized: true };
        }
        if (!contentType.includes('application/json')) {
            const text = await response.text();
            console.error('Non-JSON API response', endpoint, text.slice(0, 200));
            return {
                success: false,
                message: response.status === 404
                    ? 'Huduma haipatikani. Hakikisha server imewashwa upya.'
                    : 'Invalid server response'
            };
        }
        const data = await response.json();
        if (response.status === 429) {
            const retryAfter = data.retryAfter || response.headers.get('Retry-After');
            data.rateLimited = true;
            data.message = data.message || `Majaribio mengi. Jaribu tena baada ya sekunde ${retryAfter}.`;
        }
        // Session gone / absolute timeout — always force login as the landing page
        if (
            data
            && data.unauthorized
            && !window.location.pathname.startsWith('/login')
        ) {
            window.location.replace('/login?reason=session-expired');
        }
        return data;
    } catch (error) {
        console.error('API Error:', error);
        showToast('Hitilafu ya mtandao', 'danger');
        return { success: false, message: 'Network error' };
    }
}

function forceLoginPage(reason = 'session-expired') {
    if (window.location.pathname.startsWith('/login')) return;
    window.location.replace(`/login?reason=${encodeURIComponent(reason)}`);
}

async function ensureSessionOrLogin() {
    try {
        const result = await api('/api/auth/me');
        if (!result || result.success === false || result.unauthorized || !result.user) {
            forceLoginPage('session-expired');
            return false;
        }
        return true;
    } catch (_) {
        forceLoginPage('session-expired');
        return false;
    }
}

// Toast notifications
function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast show align-items-center text-white bg-${type} border-0`;
    toast.setAttribute('role', 'alert');
    toast.innerHTML = `
        <div class="d-flex">
            <div class="toast-body">
                <i class="bi bi-${type === 'success' ? 'check-circle' : 'exclamation-circle'} me-2"></i>
                ${message}
            </div>
            <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button>
        </div>
    `;
    container.appendChild(toast);
    
    setTimeout(() => {
        toast.remove();
    }, 5000);
}

// Format currency
function formatCurrency(amount) {
    return new Intl.NumberFormat('sw-TZ', {
        style: 'decimal',
        minimumFractionDigits: 0
    }).format(amount) + ' TZS';
}

function formatCurrencyShort(amount) {
    if (amount >= 1_000_000) return (amount / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (amount >= 1_000) return Math.round(amount / 1_000) + 'K';
    return String(amount);
}

function parseApiDate(date) {
    if (!date) return null;
    if (date instanceof Date) return Number.isNaN(date.getTime()) ? null : date;
    const d = new Date(date);
    return Number.isNaN(d.getTime()) ? null : d;
}

// Format date in Africa/Dar_es_Salaam (independent of PC timezone)
function formatDate(date) {
    const d = parseApiDate(date);
    if (!d) return '—';
    return d.toLocaleDateString('sw-TZ', {
        timeZone: BUSINESS_TZ,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    });
}

function formatDateTime(date) {
    const d = parseApiDate(date);
    if (!d) return '—';
    return d.toLocaleString('sw-TZ', {
        timeZone: BUSINESS_TZ,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    });
}

async function syncServerTime(force = false) {
    const age = Date.now() - (serverTimeCache.fetchedAtMs || 0);
    if (!force && serverTimeCache.business_date && age < 60_000) {
        return serverTimeCache;
    }
    try {
        const result = await api('/api/server-time');
        const data = result?.data || result;
        if (result?.success !== false && data?.business_date) {
            serverTimeCache = {
                timezone: data.timezone || BUSINESS_TZ,
                business_date: data.business_date,
                now_eat: data.now_eat || null,
                now_utc: data.now_utc || null,
                fetchedAtMs: Date.now(),
            };
        }
    } catch (e) {
        console.error('syncServerTime', e);
    }
    return serverTimeCache;
}

function businessTodayYmd() {
    if (serverTimeCache.business_date) return serverTimeCache.business_date;
    // Fallback only if server-time not loaded yet
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: BUSINESS_TZ,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}

// Initialize application
async function initApp() {
    console.log('Initializing app...');
    const boot = document.getElementById('appBootStatus');
    if (boot) boot.style.display = 'block';

    // Always show a page section so login never lands on a blank white content area
    const dash = document.getElementById('page-dashboard');
    if (dash && !document.querySelector('.page-section.active')) {
        dash.classList.add('active');
    }
    
    // Check authentication
    try {
        const authResult = await api('/api/auth/me');
        console.log('Auth result:', authResult);
        
        if (!authResult.success || authResult.unauthorized || !authResult.user) {
            console.log('Not authenticated, redirecting to login...');
            forceLoginPage('session-expired');
            return;
        }
        
        currentUser = authResult.user;
        console.log('User authenticated:', currentUser);

        try { await syncServerTime(true); } catch (e) { console.error('syncServerTime', e); }
        
        updateUserUI();
        setupNavigation();
        setupEventListeners();
        
        // Load initial data (do not block dashboard on failure)
        try { await loadCategories(); } catch (e) { console.error('loadCategories', e); }
        try { await loadBranches(); } catch (e) { console.error('loadBranches', e); }
        
        // Check role permissions — reveal sidebar only after filtering to prevent flash
        applyRolePermissions();
        const sidebarMenu = document.querySelector('.sidebar-menu');
        if (sidebarMenu) sidebarMenu.style.visibility = 'visible';

        // Load notifications (non-blocking)
        try { loadNotifications(); } catch (e) { console.error('loadNotifications', e); }
        
        // Navigate to the page based on current URL
        initPageFromUrl();

        if ('serviceWorker' in navigator) {
            try { navigator.serviceWorker.register('/sw.js'); } catch (e) { /* ignore */ }
        }

        // Re-check session when device wakes / tab focuses (expired → login page)
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                ensureSessionOrLogin();
                syncServerTime(true);
            }
        });
        window.addEventListener('focus', () => {
            ensureSessionOrLogin();
            syncServerTime(true);
        });
        setInterval(() => { syncServerTime(true); }, 5 * 60 * 1000);
        
        console.log('App initialized successfully');
    } catch (error) {
        console.error('Init error:', error);
        // Keep shell visible; only redirect on clear auth failure
        window.location.replace('/login');
    } finally {
        if (boot) boot.style.display = 'none';
    }
}

// Update user interface elements
function updateUserUI() {
    const userAvatar = document.querySelector('.user-avatar');
    const userName = document.querySelector('.user-name');
    const userRole = document.querySelector('.user-role');
    
    if (userAvatar) userAvatar.textContent = currentUser.fullName.charAt(0).toUpperCase();
    if (userName) userName.textContent = currentUser.fullName;
    if (userRole) {
        const roles = { 
            admin: 'Admin',
            supervisor: 'Msimamizi',
            super_admin: 'Super Admin',
            cashier: 'Karani',
            cashier_2: 'Karani 2',
            storekeeper: 'Mhifadhi Stoo',
            reception: 'Reception',
            store_viewer: 'Mwangaliaji Stoo'
        };
        userRole.textContent = roles[currentUser.role] || currentUser.role;
    }
}

// Apply role-based permissions
function applyRolePermissions() {
    if (!currentUser) return;
    
    const role = currentUser.role;
    
    // Special handling for store_viewer - only show store-orders and my-guide
    if (role === 'store_viewer') {
        // Hide ALL menu items first
        document.querySelectorAll('.menu-item').forEach(item => {
            item.style.display = 'none';
        });
        
        // Hide all menu categories
        document.querySelectorAll('.menu-category').forEach(category => {
            category.style.display = 'none';
        });
        
        // Only show my-guide (Agizo za Stoo hidden until feature is ready)
        // const storeOrdersMenuItem = document.querySelector('a[data-page="store-orders"]');
        const myGuideMenuItem = document.querySelector('a[data-page="my-guide"]');
        
        // if (storeOrdersMenuItem) storeOrdersMenuItem.style.display = 'block'; // TODO: re-enable when Agizo feature is ready
        if (myGuideMenuItem) myGuideMenuItem.style.display = 'block';
        
        return; // Exit early for store_viewer
    }
    
    // Show role-specific guide menu item (Mwongozo) for all roles except admin (admin uses full docs)
    const myGuideMenuItem = document.querySelector('a[data-page="my-guide"]');
    const adminDocsMenuItem = document.querySelector('a[data-page="docs"]');
    
    if (role === 'admin') {
        // Admin sees full documentation
        if (myGuideMenuItem) myGuideMenuItem.style.display = 'none';
        if (adminDocsMenuItem) adminDocsMenuItem.style.display = 'block';
    } else {
        // All other roles see role-specific guide (Mwongozo)
        if (myGuideMenuItem) myGuideMenuItem.style.display = 'block';
        if (adminDocsMenuItem) adminDocsMenuItem.style.display = 'none';
    }
    
    // TODO: Agizo pages (pending-orders, ongoing-orders, store-orders) hidden until feature is ready
    // Re-enable by uncommenting the display = 'block' lines below.
    const pendingOrdersMenuItem = document.querySelector('a[data-page="pending-orders"]');
    if (pendingOrdersMenuItem) pendingOrdersMenuItem.style.display = 'none';
    // if (pendingOrdersMenuItem && (role === 'cashier' || role === 'admin')) pendingOrdersMenuItem.style.display = 'block';

    const ongoingOrdersMenuItem = document.querySelector('a[data-page="ongoing-orders"]');
    if (ongoingOrdersMenuItem) ongoingOrdersMenuItem.style.display = 'none';
    // if (ongoingOrdersMenuItem && role !== 'store_viewer') ongoingOrdersMenuItem.style.display = 'block';

    const storeOrdersMenuItem = document.querySelector('a[data-page="store-orders"]');
    if (storeOrdersMenuItem) storeOrdersMenuItem.style.display = 'none';
    // if (storeOrdersMenuItem && (role === 'admin')) storeOrdersMenuItem.style.display = 'block';
    
    // Hide credits menu for reception
    const creditsMenuItem = document.querySelector('a[data-page="credits"]');
    if (creditsMenuItem) {
        if (role === 'reception') {
            creditsMenuItem.style.display = 'none';
        }
    }

    // Dashboard / Ripoti: super_admin only (admin lands on Mauzo)
    
    // Supervisor (msimamizi mashineni): mill sidebar pages only — no shop Wateja / shop Madeni
    if (role === 'supervisor') {
        document.body.classList.add('supervisor-shell');
        const millPages = new Set([
            'mill', 'mill-manunuzi', 'mill-usagaji', 'mill-stoo', 'mill-pos',
            'mill-mauzo', 'mill-wateja', 'mill-madeni', 'my-guide',
        ]);
        document.querySelectorAll('.menu-item[data-page]').forEach((item) => {
            const p = item.dataset.page;
            item.style.display = millPages.has(p) ? '' : 'none';
        });
    } else {
        document.body.classList.remove('supervisor-shell');
    }
    
    // Hide / show menu items based on role (must re-show allowed ones)
    document.querySelectorAll('[data-role]').forEach(el => {
        const allowedRoles = el.dataset.role.split(',').map((r) => r.trim());
        el.style.display = allowedRoles.includes(role) ? '' : 'none';
    });

    // Admin cannot assign mashineni supervisor / super_admin roles
    syncUserRoleOptionsForActor();
}

function syncUserRoleOptionsForActor() {
    const isSuper = currentUser && currentUser.role === 'super_admin';
    document.querySelectorAll('#userRole option[data-superadmin-only="true"]').forEach((opt) => {
        opt.hidden = !isSuper;
        opt.disabled = !isSuper;
    });
}

// Setup navigation
function setupNavigation() {
    document.querySelectorAll('.menu-item[data-page]').forEach(item => {
        item.addEventListener('click', function(e) {
            e.preventDefault();
            const page = this.dataset.page;
            navigateTo(page, true);
        });
    });
    
    // Handle browser back/forward buttons
    window.addEventListener('popstate', function(e) {
        const page = getPageFromUrl();
        navigateTo(page, false);
    });
}

// Get page name from current URL
function getPageFromUrl() {
    let path = window.location.pathname || '/';
    path = path.replace(/\/+$/, ''); // trailing slash
    let page = path.substring(1) || 'dashboard';
    page = page.replace(/\.html$/i, '');
    if (!page || page === 'index') page = 'dashboard';
    return page;
}

// Initialize page based on URL
function initPageFromUrl() {
    let page = getPageFromUrl();
    
    // Redirect store_viewer to store-orders if accessing unauthorized page or dashboard
    if (currentUser && currentUser.role === 'store_viewer') {
        const allowedPages = ['store-orders', 'my-guide'];
        if (!allowedPages.includes(page) || page === 'dashboard' || page === '') {
            page = 'store-orders';
        }
    }

    // Admin: Mauzo is the landing page (no Dashboard / Ripoti)
    if (currentUser && currentUser.role === 'admin') {
        if (page === 'dashboard' || page === 'reports' || page === '') page = 'sales';
    }

    // Storekeeper and reception don't have a dashboard — redirect to their main page
    if (currentUser && currentUser.role === 'storekeeper') {
        if (page === 'dashboard' || page === '') page = 'stock';
    }
    if (currentUser && currentUser.role === 'reception') {
        if (page === 'dashboard' || page === '') page = 'pos';
    }
    if (currentUser && (currentUser.role === 'cashier' || currentUser.role === 'cashier_2')) {
        if (page === 'dashboard' || page === '') page = 'pos';
    }
    if (currentUser && currentUser.role === 'supervisor') {
        if (page === 'dashboard' || page === '' || page === 'mill') page = 'mill-manunuzi';
    }
    
    navigateTo(page, false);
}

// Navigate to page
const MILL_SUB_PAGES = {
    mill: 'manunuzi',
    'mill-manunuzi': 'manunuzi',
    'mill-usagaji': 'usagaji',
    'mill-stoo': 'stoo',
    'mill-pos': 'pos',
    'mill-mauzo': 'mauzo',
    'mill-wateja': 'wateja',
    'mill-madeni': 'madeni',
};

function switchMillTab(tab) {
    const map = {
        manunuzi: 'millTabManunuzi',
        usagaji: 'millTabUsagaji',
        stoo: 'millTabStoo',
        pos: 'millTabPos',
        mauzo: 'millTabMauzo',
        wateja: 'millTabWateja',
        madeni: 'millTabMadeni',
    };
    const titles = {
        manunuzi: 'Manunuzi',
        usagaji: 'Usagaji',
        stoo: 'Stoo',
        pos: 'POS',
        mauzo: 'Mauzo',
        wateja: 'Wateja',
        madeni: 'Madeni',
    };
    document.querySelectorAll('.mill-pane').forEach((el) => {
        el.style.display = 'none';
    });
    const pane = document.getElementById(map[tab] || map.manunuzi);
    if (pane) pane.style.display = '';
    const heading = document.getElementById('millPageHeading');
    if (heading) {
        heading.innerHTML = `<i class="bi bi-gear-wide-connected me-2"></i>${titles[tab] || 'Mashineni'}`;
    }
}

function navigateTo(page, updateUrl = true) {
    // Redirect settings sub-pages to the settings page
    const settingsSubPages = ['branches', 'logs'];
    const stockSubPages = ['products', 'categories'];
    let effectivePage = settingsSubPages.includes(page) ? 'settings' : page;
    if (stockSubPages.includes(page)) effectivePage = 'stock';
    if (MILL_SUB_PAGES[page]) effectivePage = 'mill';
    // Legacy /mill → Manunuzi
    if (page === 'mill') page = 'mill-manunuzi';

    // Update active menu item (highlight the sidebar subpage, not just page-mill)
    document.querySelectorAll('.menu-item').forEach(item => {
        item.classList.remove('active');
        if (item.dataset.page === page || (effectivePage !== 'mill' && item.dataset.page === effectivePage)) {
            item.classList.add('active');
        }
    });
    
    // Check if store_viewer is trying to access unauthorized pages
    if (currentUser && currentUser.role === 'store_viewer') {
        const allowedPages = ['store-orders', 'my-guide'];
        if (!allowedPages.includes(page)) {
            navigateTo('store-orders', true);
            showToast('Huna ruhusa ya kuona ukurasa huu. Unaweza kuona tu "Agizo za Stoo" na "Mwongozo"', 'warning');
            return;
        }
    }

    // Admin cannot open Dashboard or Ripoti — Mauzo is home
    if (currentUser && currentUser.role === 'admin' && (page === 'dashboard' || page === 'reports')) {
        navigateTo('sales', true);
        return;
    }
    
    // Show active page section
    document.querySelectorAll('.page-section').forEach(section => {
        section.classList.remove('active');
    });
    
    const targetSection = document.getElementById(`page-${effectivePage}`);
    if (targetSection) {
        targetSection.classList.add('active');
    } else {
        // If page doesn't exist or user doesn't have access, redirect appropriately
        if (currentUser && currentUser.role === 'reception' && page === 'credits') {
            navigateTo('dashboard', true);
            showToast('Huna ruhusa ya kuona ukurasa huu', 'warning');
            return;
        }
        if (currentUser && currentUser.role === 'store_viewer') {
            navigateTo('store-orders', true);
            showToast('Huna ruhusa ya kuona ukurasa huu', 'warning');
            return;
        }
        // Unknown route → show dashboard instead of blank content
        const fallback = document.getElementById('page-dashboard');
        if (fallback) {
            fallback.classList.add('active');
            effectivePage = 'dashboard';
            page = 'dashboard';
        }
    }
    
    // Update page title
    const titles = {
        dashboard: 'Dashboard',
        pos: 'Point of Sale',
        products: 'Stoo',
        categories: 'Stoo',
        stock: 'Stoo',
        sales: 'Mauzo',
        purchases: 'Manunuzi',
        suppliers: 'Wasambazaji',
        'supplier-statement': 'Taarifa ya Msambazaji',
        customers: 'Wateja',
        credits: 'Madeni',
        mill: 'Manunuzi',
        'mill-manunuzi': 'Manunuzi',
        'mill-usagaji': 'Usagaji',
        'mill-stoo': 'Stoo',
        'mill-pos': 'POS',
        'mill-mauzo': 'Mauzo',
        'mill-wateja': 'Wateja',
        'mill-madeni': 'Madeni',
        expenses: 'Matumizi',
        'ongoing-orders': 'Agizo za Endelea',
        'pending-orders': 'Agizo za Kuthibitisha',
        'store-orders': 'Agizo za Stoo',
        reports: 'Ripoti',
        'my-guide': 'Mwongozo',
        docs: 'Mwongozo (Admin)',
        branches: 'Mipangilio',
        users: 'Watumiaji',
        settings: 'Mipangilio',
        logs: 'Mipangilio',
    };
    
    const pageTitle = titles[page] || page;
    document.querySelector('.page-title').textContent = pageTitle;
    document.title = `${pageTitle} - HASLIM GROUP`;
    currentPage = page;
    
    // Update URL without page reload
    if (updateUrl) {
        const newUrl = `/${page}`;
        window.history.pushState({ page: page }, pageTitle, newUrl);
    }
    
    // Load page-specific data
    loadPageData(page);
    
    // Close sidebar on mobile
    document.querySelector('.sidebar')?.classList.remove('show');
    document.querySelector('.sidebar-overlay')?.classList.remove('show');
}

// Load page-specific data
async function loadPageData(page) {
    switch(page) {
        case 'dashboard':
            await loadDashboard();
            break;
        case 'pos':
            await loadPOS();
            break;
        case 'products':
            switchStockTab('bidhaa');
            await loadProducts();
            break;
        case 'categories':
            switchStockTab('kategoria');
            await loadCategoriesList();
            break;
        case 'stock':
            switchStockTab('bidhaa');
            await loadProducts();
            break;
        case 'sales':
            await loadSales();
            break;
        case 'purchases':
            await loadPurchases();
            break;
        case 'suppliers':
            await loadSuppliers();
            break;
        case 'supplier-statement':
            if (currentSupplierStatementId) {
                await loadSupplierStatement(currentSupplierStatementId, currentSupplierStatementPreset || 'month');
            }
            break;
        case 'customers':
            await loadCustomers();
            break;
        case 'mill':
        case 'mill-manunuzi':
        case 'mill-usagaji':
        case 'mill-stoo':
        case 'mill-pos':
        case 'mill-mauzo':
        case 'mill-wateja':
        case 'mill-madeni':
            switchMillTab(MILL_SUB_PAGES[page] || 'manunuzi');
            await loadMillPage();
            break;
        case 'credits':
            // Check if user has permission (not reception)
            if (currentUser && currentUser.role === 'reception') {
                navigateTo('dashboard', true);
                showToast('Huna ruhusa ya kuona ukurasa huu', 'warning');
                return;
            }
            await loadCredits();
            break;
        case 'expenses':
            await loadExpenses();
            break;
        case 'ongoing-orders':
            await loadOngoingOrders();
            break;
        case 'pending-orders':
            await loadPendingOrders();
            break;
        case 'store-orders':
            await loadStoreOrders();
            break;
        case 'reports':
            await loadReports();
            break;
        case 'branches':
            switchSettingsTab('branches');
            await loadBranchesList();
            break;
        case 'users':
            await loadUsers();
            break;
        case 'logs':
            switchSettingsTab('logs');
            await loadActivityLogs();
            break;
        case 'settings':
            switchSettingsTab('general');
            await loadSettings();
            break;
        case 'docs':
            // Full documentation for admin
            break;
        case 'my-guide':
            await loadRoleSpecificGuide();
            break;
    }
}

// Setup event listeners
// =========================
// SETTINGS TABS
// =========================
function switchSettingsTab(tab) {
    // Make sure settings page is showing
    const settingsPage = document.getElementById('page-settings');
    if (settingsPage && !settingsPage.classList.contains('active')) {
        document.querySelectorAll('.page-section').forEach(s => s.classList.remove('active'));
        settingsPage.classList.add('active');
        document.querySelectorAll('.menu-item').forEach(item => {
            item.classList.toggle('active', item.dataset.page === 'settings');
        });
    }

    const panes = ['general', 'branches', 'logs'];
    panes.forEach(p => {
        const pane = document.getElementById(`settingsPane-${p}`);
        const tabEl = document.getElementById(`settingsTab-${p}`);
        if (pane) pane.style.display = p === tab ? '' : 'none';
        if (tabEl) tabEl.classList.toggle('active', p === tab);
    });

    // Load data for the selected tab
    if (tab === 'branches') loadBranchesList();
    if (tab === 'logs') loadActivityLogs();
}

function switchStockTab(tab) {
    // Make sure stock page is showing
    const stockPage = document.getElementById('page-stock');
    if (stockPage && !stockPage.classList.contains('active')) {
        document.querySelectorAll('.page-section').forEach(s => s.classList.remove('active'));
        stockPage.classList.add('active');
        document.querySelectorAll('.menu-item').forEach(item => {
            item.classList.toggle('active', item.dataset.page === 'stock');
        });
    }

    const panes = ['bidhaa', 'stoo', 'kategoria'];
    panes.forEach(p => {
        const pane = document.getElementById(`stockPane-${p}`);
        const tabEl = document.getElementById(`stockTab-${p}`);
        if (pane) pane.style.display = p === tab ? '' : 'none';
        if (tabEl) tabEl.classList.toggle('active', p === tab);
    });

    // Load data for the selected tab
    if (tab === 'bidhaa') loadProducts();
    if (tab === 'stoo') loadStock();
    if (tab === 'kategoria') loadCategoriesList();
}

function toggleFullscreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
    } else {
        document.exitFullscreen();
    }
}

document.addEventListener('fullscreenchange', () => {
    const icon = document.getElementById('fullscreenIcon');
    if (!icon) return;
    if (document.fullscreenElement) {
        icon.className = 'bi bi-fullscreen-exit';
        document.getElementById('fullscreenBtn').title = 'Exit Full Screen';
    } else {
        icon.className = 'bi bi-fullscreen';
        document.getElementById('fullscreenBtn').title = 'Full Screen';
    }
});

function setupEventListeners() {
    // Sidebar toggle
    document.querySelector('.toggle-sidebar')?.addEventListener('click', () => {
        document.querySelector('.sidebar').classList.toggle('show');
        document.querySelector('.sidebar-overlay').classList.toggle('show');
    });
    
    document.querySelector('.sidebar-overlay')?.addEventListener('click', () => {
        document.querySelector('.sidebar').classList.remove('show');
        document.querySelector('.sidebar-overlay').classList.remove('show');
    });
    
    // Logout
    document.getElementById('btnLogout')?.addEventListener('click', async () => {
        if (confirm('Una uhakika unataka kutoka?')) {
            await api('/api/auth/logout', { method: 'POST' });
            window.location.href = '/login';
        }
    });
    
    // Notification button
    document.getElementById('notificationBtn')?.addEventListener('click', () => {
        document.getElementById('notificationPanel').classList.toggle('show');
    });
    
    // Close notification panel when clicking outside
    document.addEventListener('click', (e) => {
        const panel = document.getElementById('notificationPanel');
        const btn = document.getElementById('notificationBtn');
        if (panel && btn && !panel.contains(e.target) && !btn.contains(e.target)) {
            panel.classList.remove('show');
        }
    });
}

// =========================
// DASHBOARD
// =========================
function escHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[ch]));
}

function showStandardDashboard() {
    const page = document.getElementById('page-dashboard');
    const superRoot = document.getElementById('superAdminDashboard');
    if (!page) return;
    document.body.classList.remove('superadmin-shell');
    [...page.children].forEach((el) => {
        el.style.display = el === superRoot ? 'none' : '';
    });
}

function renderSuperAdminDashboard(data) {
    const sales = data.sales_today || {};
    const mill = data.mill || {};
    const topN = 4;

    const splitEntries = Object.entries(sales.payment_split || {})
        .sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0))
        .slice(0, topN);
    const splitRows = splitEntries.map(([method, amount]) => `
        <tr>
            <td class="text-truncate">${escHtml(method)}</td>
            <td class="text-end text-nowrap">${formatCurrency(amount || 0)}</td>
        </tr>
    `).join('') || '<tr><td colspan="2" class="text-muted">Hakuna mauzo leo.</td></tr>';

    const allSupplierDebts = data.supplier_debts || [];
    const supplierDebts = allSupplierDebts.slice(0, topN);
    const supplierDebtRows = supplierDebts.map((s) => {
        const debt = Number(s.open_debt || 0) || 0;
        const nameEsc = String(s.name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        return `
        <tr>
            <td class="text-truncate" style="max-width:9rem">${escHtml(s.name || '')}</td>
            <td class="d-none d-sm-table-cell text-truncate" style="max-width:7rem">${escHtml(s.phone || '')}</td>
            <td class="text-end text-nowrap">${formatCurrency(debt)}</td>
            <td class="text-end text-nowrap">
                <button type="button" class="btn btn-sm btn-success py-0 px-2"
                    onclick="showSupplierPaymentModal('${s.id}','${nameEsc}',${debt})">Lipa</button>
            </td>
        </tr>`;
    }).join('') || '<tr><td colspan="4" class="text-muted text-center">Hakuna deni.</td></tr>';

    const salesDebts = (data.sales_debts || []).slice(0, topN);
    const salesDebtRows = salesDebts.map((c) => `
        <tr>
            <td class="text-truncate" style="max-width:9rem">${escHtml(c.name || '')}</td>
            <td class="d-none d-sm-table-cell text-truncate" style="max-width:7rem">${escHtml(c.phone || '')}</td>
            <td class="text-end text-nowrap">${formatCurrency(c.open_debt || 0)}</td>
        </tr>
    `).join('') || '<tr><td colspan="3" class="text-muted text-center">Hakuna deni.</td></tr>';

    const cashMauzo = Number(sales.payment_split?.cash || 0)
        + Number(sales.payment_split?.card || 0)
        + Number(sales.payment_split?.mobile || 0)
        + Number(sales.payment_split?.mpesa || 0)
        + Number(sales.payment_split?.mixx || 0)
        + Number(sales.payment_split?.tigopesa || 0)
        + Number(sales.payment_split?.airtel || 0);
    const creditMauzo = Number(sales.payment_split?.credit || 0);
    const businessDate = data.business_date ? ` · ${escHtml(data.business_date)}` : '';

    return `
        <div class="row g-2 g-md-3 mb-3 super-kpi-row">
            <div class="col-6 col-md-3">
                <div class="kpi-card kpi-blue">
                    <div class="kpi-value">${formatCurrency(sales.total || 0)}</div>
                    <div class="kpi-label">Mauzo ya Leo</div>
                    <div class="kpi-sub">${sales.count || 0} mauzo${businessDate}</div>
                    <div class="kpi-sub">Taslimu ${formatCurrency(cashMauzo)} · Mkopo ${formatCurrency(creditMauzo)}</div>
                </div>
            </div>
            <div class="col-6 col-md-3">
                <div class="kpi-card kpi-blue">
                    <div class="kpi-value">${formatCurrency(sales.profit || 0)}</div>
                    <div class="kpi-label">Faida leo</div>
                    <div class="kpi-sub">Jumla ${formatCurrency(sales.profit_jumla || 0)} · Rejareja ${formatCurrency(sales.profit_rejareja || 0)}</div>
                </div>
            </div>
            <div class="col-6 col-md-3" role="button" tabindex="0" onclick="navigateTo('expenses', true)" title="Fungua matumizi">
                <div class="kpi-card kpi-blue">
                    <div class="kpi-value">${formatCurrency(sales.matumizi ?? data.matumizi_today ?? 0)}</div>
                    <div class="kpi-label">Matumizi leo</div>
                    <div class="kpi-sub">bofya fungua</div>
                </div>
            </div>
            <div class="col-6 col-md-3">
                <div class="kpi-card kpi-blue">
                    <div class="kpi-value">${formatCurrency(sales.profit_halisi ?? data.profit_halisi ?? ((Number(sales.profit) || 0) - (Number(sales.matumizi) || 0)))}</div>
                    <div class="kpi-label">Faida hali</div>
                    <div class="kpi-sub">Faida − Matumizi</div>
                </div>
            </div>
        </div>
        <div class="row g-2 g-md-3 mb-3 super-kpi-row">
            <div class="col-6 col-md-3" role="button" tabindex="0" onclick="navigateTo('suppliers', true)" title="Fungua wasambazaji">
                <div class="kpi-card kpi-blue">
                    <div class="kpi-value">${formatCurrency(data.supplier_debt_total || 0)}</div>
                    <div class="kpi-label">Wasambazaji Madeni</div>
                    <div class="kpi-sub">${allSupplierDebts.length} deni · bofya</div>
                </div>
            </div>
            <div class="col-6 col-md-3" role="button" tabindex="0" onclick="navigateTo('credits', true)" title="Fungua madeni ya wateja">
                <div class="kpi-card kpi-blue">
                    <div class="kpi-value">${formatCurrency(data.sales_debt_total || 0)}</div>
                    <div class="kpi-label">Madeni ya wateja</div>
                    <div class="kpi-sub">bofya fungua</div>
                </div>
            </div>
        </div>
        <div class="row g-2 g-md-3 mb-3" id="superMillKpis">
            <div class="col-6 col-md-3"><div class="data-card p-2 p-md-3"><div class="text-muted small">Mauzo mashineni</div><div class="fs-6 fs-md-5 fw-bold text-truncate">${formatCurrency(mill.pack_sales_total || 0)}</div><div class="small text-muted text-truncate">Sembe ${mill.sembe_kg || 0}kg · Dona ${mill.dona_kg || 0}kg</div></div></div>
            <div class="col-6 col-md-3"><div class="data-card p-2 p-md-3"><div class="text-muted small">Mahindi (in)</div><div class="fs-6 fs-md-5 fw-bold">${Number(mill.maize_kg_in || 0).toLocaleString()} kg</div></div></div>
            <div class="col-6 col-md-3"><div class="data-card p-2 p-md-3"><div class="text-muted small">Deni mawakala</div><div class="fs-6 fs-md-5 fw-bold text-truncate">${formatCurrency(mill.agent_debt_open || 0)}</div></div></div>
            <div class="col-6 col-md-3"><div class="data-card p-2 p-md-3"><div class="text-muted small">Deni wanunuzi</div><div class="fs-6 fs-md-5 fw-bold text-truncate">${formatCurrency(mill.buyer_debt_open || 0)}</div></div></div>
        </div>
        <div class="row g-2 g-md-3 mb-3">
            <div class="col-12 col-md-4">
                <div class="data-card h-100">
                    <div class="data-card-header py-2 px-3"><h6 class="mb-0">Malipo leo</h6></div>
                    <div class="table-responsive">
                        <table class="table table-sm mb-0 align-middle"><tbody>${splitRows}</tbody></table>
                    </div>
                </div>
            </div>
            <div class="col-12 col-md-8">
                <div class="data-card h-100">
                    <div class="data-card-header py-2 px-3 d-flex justify-content-between align-items-center gap-2 flex-wrap">
                        <h6 class="mb-0">Madeni</h6>
                        <div class="d-flex gap-1">
                            <button type="button" class="btn btn-sm btn-outline-primary" onclick="navigateTo('credits', true)">Wateja</button>
                            <button type="button" class="btn btn-sm btn-outline-success" onclick="navigateTo('suppliers', true)">Wasambazaji</button>
                            <button type="button" class="btn btn-sm btn-outline-secondary" onclick="navigateTo('mill-madeni', true)">Mashineni</button>
                    </div>
                </div>
                    <div class="p-2 p-md-3">
                        <div class="d-flex justify-content-between gap-2 mb-2 small">
                            <span class="text-truncate">Wateja</span>
                            <strong class="text-nowrap">${formatCurrency(data.sales_debt_total || 0)}</strong>
            </div>
                        <div class="d-flex justify-content-between gap-2 mb-2 small">
                            <span class="text-truncate">Wasambazaji</span>
                            <strong class="text-nowrap">${formatCurrency(data.supplier_debt_total || 0)}</strong>
        </div>
                        <div class="d-flex justify-content-between gap-2 small">
                            <span class="text-truncate">Mashineni</span>
                            <strong class="text-nowrap">${formatCurrency((mill.agent_debt_open || 0) + (mill.buyer_debt_open || 0))}</strong>
            </div>
        </div>
                </div>
            </div>
        </div>
        <div class="row g-2 g-md-3">
            <div class="col-12 col-md-6">
                <div class="data-card h-100">
                    <div class="data-card-header py-2 px-3 d-flex justify-content-between align-items-center gap-2">
                        <h6 class="mb-0">Deni wasambazaji</h6>
                        <button type="button" class="btn btn-sm btn-link p-0" onclick="navigateTo('suppliers', true)">Ona zote</button>
                    </div>
                    <div class="table-responsive">
                        <table class="table table-sm mb-0 align-middle">
                            <thead><tr><th>Jina</th><th class="d-none d-sm-table-cell">Simu</th><th class="text-end">Deni</th><th class="text-end">Lipa</th></tr></thead>
                            <tbody>${supplierDebtRows}</tbody>
                        </table>
                    </div>
                </div>
            </div>
            <div class="col-12 col-md-6">
                <div class="data-card h-100">
                    <div class="data-card-header py-2 px-3 d-flex justify-content-between align-items-center gap-2">
                        <h6 class="mb-0">Deni mauzo</h6>
                        <button type="button" class="btn btn-sm btn-link p-0" onclick="navigateTo('credits', true)">Ona zote</button>
                    </div>
                    <div class="table-responsive">
                        <table class="table table-sm mb-0 align-middle">
                            <thead><tr><th>Mteja</th><th class="d-none d-sm-table-cell">Simu</th><th class="text-end">Deni</th></tr></thead>
                            <tbody>${salesDebtRows}</tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    `;
}

async function loadSuperAdminDashboard() {
    const page = document.getElementById('page-dashboard');
    const superRoot = document.getElementById('superAdminDashboard');
    if (!page || !superRoot) return;
    document.body.classList.add('superadmin-shell');
    document.body.classList.remove('supervisor-shell');
    [...page.children].forEach((el) => {
        el.style.display = el === superRoot ? 'block' : 'none';
    });
    superRoot.innerHTML = '<p class="text-muted p-3 mb-0">Loading…</p>';
    const [result, mill] = await Promise.all([
        api('/api/dashboard/super'),
        api('/api/mill/dashboard'),
    ]);
    if (!result.success) {
        superRoot.innerHTML = `<p class="text-danger p-3 mb-0">${escHtml(result.message || 'Failed to load')}</p>`;
        return;
    }
    const data = result.data || {};
    if (mill.success) data.mill = mill.data || mill;
    superRoot.innerHTML = renderSuperAdminDashboard(data);
}

async function loadDashboard() {
    const role = currentUser && currentUser.role;
    if (role === 'super_admin') {
        await loadSuperAdminDashboard();
        return;
    }
    // Admin lands on Mauzo instead of the old shop dashboard
    if (role === 'admin') {
        navigateTo('sales', true);
        return;
    }
    showStandardDashboard();
    if (role === 'storekeeper') {
        navigateTo('stock', true);
        return;
    }
    if (role === 'reception') {
        navigateTo('pos', true);
        return;
    }
    if (role === 'store_viewer') {
        navigateTo('store-orders', true);
        return;
    }

    const result = await api('/api/dashboard/stats');
    if (!result.success) return;

    let data = result.data;

    // Cashier uses the same shop-wide MySQL stats as Flutter POS (Laravel SoT).
    // Do not re-filter to "own sales" here — that diverged mobile vs browser.

    // Hide financial information for Reception role
    const isReception = false; // reception is redirected above, kept for safety
    
    // Hide financial stat cards for Reception
    const todayRevenueCard = document.getElementById('todayRevenueCard');
    const weekRevenueCard = document.getElementById('weekRevenueCard');
    const monthRevenueCard = document.getElementById('monthRevenueCard');
    const monthlyChartCard = document.getElementById('monthlyChartCard');
    const debtsChartCard = document.getElementById('debtsChartCard');
    const topProductsCard = document.getElementById('topProductsCard');
    const revenueColumnHeader = document.querySelector('#topProductsHeader .revenue-column');
    
    if (isReception) {
        if (todayRevenueCard) todayRevenueCard.style.display = 'none';
        if (weekRevenueCard) weekRevenueCard.style.display = 'none';
        if (monthRevenueCard) monthRevenueCard.style.display = 'none';
        if (monthlyChartCard) monthlyChartCard.style.display = 'none';
        if (debtsChartCard) debtsChartCard.style.display = 'none';
        if (topProductsCard) topProductsCard.style.display = 'none';
    } else {
        // Show and update financial stat cards for other roles
        if (todayRevenueCard) todayRevenueCard.style.display = '';
        if (weekRevenueCard) weekRevenueCard.style.display = '';
        if (monthRevenueCard) monthRevenueCard.style.display = '';
        if (monthlyChartCard) monthlyChartCard.style.display = '';
        if (debtsChartCard) debtsChartCard.style.display = '';
        if (topProductsCard) topProductsCard.style.display = '';
        
        // Update financial stat cards for other roles
        if (document.getElementById('todayRevenue')) {
            document.getElementById('todayRevenue').textContent = formatCurrency(data.today.revenue);
            document.getElementById('todayTransactions').textContent = data.today.transactions;
        }
        if (document.getElementById('weekRevenue')) {
            document.getElementById('weekRevenue').textContent = formatCurrency(data.week.revenue);
        }
        if (document.getElementById('monthRevenue')) {
            document.getElementById('monthRevenue').textContent = formatCurrency(data.month.revenue);
        }

        // ── 3-Month Revenue Chart ─────────────────────────────────
        const monthlyChartEl = document.getElementById('monthlyRevenueChart');
        if (monthlyChartEl) {
            const last3 = (data.salesByMonth || []).slice(-3);
            const maxVal = Math.max(...last3.map(m => m.revenue), 1);
            monthlyChartEl.innerHTML = `
                <div class="mini-bar-chart">
                    ${last3.map(m => {
                        const pct = Math.max(4, Math.round((m.revenue / maxVal) * 100));
                        return `
                            <div class="mini-bar-col">
                                <div class="mini-bar-value">${formatCurrencyShort(m.revenue)}</div>
                                <div class="mini-bar" style="height:${pct}%;"></div>
                                <div class="mini-bar-label">${m.month} ${m.year}</div>
                            </div>`;
                    }).join('')}
                </div>`;
        }

        // ── Madeni vs Makusanyo Chart ─────────────────────────────
        const debtsChartEl = document.getElementById('debtsVsCollectedChart');
        if (debtsChartEl) {
            const outstanding = data.debts.total || 0;
            const collected = data.debts.collected || 0;
            const maxVal = Math.max(outstanding, collected, 1);
            const outPct = Math.max(2, Math.round((outstanding / maxVal) * 100));
            const colPct = Math.max(2, Math.round((collected / maxVal) * 100));
            debtsChartEl.innerHTML = `
                <div class="hbar-chart">
                    <div class="hbar-row">
                        <div class="hbar-label-row">
                            <span><i class="bi bi-cash-coin me-1" style="color:#0d6efd;"></i>Makusanyo</span>
                            <span style="color:#0d6efd;font-weight:700;">${formatCurrency(collected)}</span>
                        </div>
                        <div class="hbar-track">
                            <div class="hbar-fill hbar-blue" style="width:${colPct}%;"></div>
                        </div>
                    </div>
                    <div class="hbar-row">
                        <div class="hbar-label-row">
                            <span><i class="bi bi-exclamation-circle me-1" style="color:#e6a800;"></i>Madeni Baki</span>
                            <span style="color:#e6a800;font-weight:700;">${formatCurrency(outstanding)}</span>
                        </div>
                        <div class="hbar-track">
                            <div class="hbar-fill hbar-yellow" style="width:${outPct}%;"></div>
                        </div>
                    </div>
                    <div class="hbar-footer">
                        Wanadaiwa: <strong>${data.debts.count}</strong> &nbsp;|&nbsp; Jumla ya Mkopo: <strong>${formatCurrency(outstanding + collected)}</strong>
                    </div>
                </div>`;
        }
    }
    
    // Always update non-financial stats
    if (document.getElementById('lowStockCount')) {
        document.getElementById('lowStockCount').textContent = data.products.lowStock;
    }
    
    // Low stock alerts — primary blue colors
    const lowStockList = document.getElementById('lowStockList');
    if (lowStockList) {
        const lsItems = data.lowStockProducts || [];
        lowStockList.innerHTML = lsItems.length
            ? lsItems.map(p => `
                <div class="alert-item low-stock">
                    <div>
                        <strong>${p.name}</strong>
                        <div class="text-muted small">Stock: ${p.currentStock} ${p.unit || 'pcs'}</div>
                    </div>
                    <span class="badge bg-primary">${p.currentStock}</span>
                </div>`).join('')
            : '<p class="text-muted text-center py-3 mb-0">Hakuna bidhaa zenye stock chini</p>';
    }

    // Top products — show first 3 rows; reveal footer if there are more
    const topProductsList = document.getElementById('topProductsList');
    const topProductsFooter = document.getElementById('topProductsFooter');
    const topProductsMeta = document.getElementById('topProductsMeta');
    if (topProductsList && !isReception) {
        const all = data.topProducts || [];
        const visible = all.slice(0, 3);
        const medalColors = ['text-warning', 'text-secondary', 'text-danger'];
        topProductsList.innerHTML = visible.length
            ? visible.map((p, i) => `
                <tr>
                    <td><i class="bi bi-trophy-fill ${medalColors[i] || 'text-muted'}"></i> ${i + 1}</td>
                    <td><strong>${p.productName}</strong></td>
                    <td>${p.totalQuantity}</td>
                    <td>${formatCurrency(p.totalRevenue)}</td>
                </tr>`).join('')
            : '<tr><td colspan="4" class="text-center text-muted py-3">Hakuna data</td></tr>';
        if (topProductsMeta) topProductsMeta.textContent = all.length > 3 ? `Top 3 kati ya ${all.length}` : '';
        if (topProductsFooter) topProductsFooter.style.display = all.length > 3 ? '' : 'none';
    }
    
    // Sales chart - hide for Reception
    if (window.salesChart && !isReception) {
        window.salesChart.data.labels = data.salesByDay.map(d => d.dayName);
        window.salesChart.data.datasets[0].data = data.salesByDay.map(d => d.revenue);
        window.salesChart.update();
    }
}

// =========================
// PRODUCTS
// =========================
async function loadProducts() {
    const result = await api('/api/products');
    if (!result.success) {
        console.error('Failed to load products:', result.message);
        products = [];
        return;
    }
    
    products = result.data || [];
    allProducts = [...products]; // Store original data for search
    
    // Load suppliers for product modal dropdown
    await loadSuppliers();
    
    renderProductsTable();
}

function filterProductsTable() {
    const searchInput = document.getElementById('productsSearchInput');
    if (!searchInput) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        products = [...allProducts];
    } else {
        products = allProducts.filter(p => {
            const searchText = `${p.name || ''} ${p.sku || ''} ${p.categoryName || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
    }
    
    productsCurrentPage = 1;
    renderProductsTable(1);
}

function renderProductsTable(page = productsCurrentPage) {
    const tbody = document.getElementById('productsTableBody');
    if (!tbody) return;

    productsCurrentPage = page;
    const totalPages = Math.max(1, Math.ceil(products.length / PRODUCTS_PAGE_LIMIT));
    const start = (page - 1) * PRODUCTS_PAGE_LIMIT;
    const pageItems = products.slice(start, start + PRODUCTS_PAGE_LIMIT);

    if (pageItems.length === 0) {
        tbody.innerHTML = '<tr><td colspan="11" class="text-center text-muted">Hakuna matokeo yaliyopatikana</td></tr>';
        renderPagination('productsPagination', 1, 1, renderProductsTable);
        return;
    }

    tbody.innerHTML = pageItems.map(p => {
        const buy = Number(p.costPrice ?? 0) || 0;
        const jumla = Number(p.wholesalePrice ?? 0) || 0;
        const sell = Number(p.retailPrice ?? p.price ?? 0) || 0;
        const jumlaMargin = jumla - buy;
        const margin = sell - buy;
        return `
        <tr>
            <td>${p.sku}</td>
            <td>${p.name}</td>
            <td>${p.categoryName}</td>
            <td>${formatCurrency(buy)}</td>
            <td>${formatCurrency(jumla)}</td>
            <td>${formatCurrency(sell)}</td>
            <td class="${jumlaMargin < 0 ? 'text-danger' : 'text-success'}">${formatCurrency(jumlaMargin)}</td>
            <td class="${margin < 0 ? 'text-danger' : 'text-success'}">${formatCurrency(margin)}</td>
            <td>${p.unit}</td>
            <td>
                <span class="badge ${p.currentStock <= p.minStock ? 'bg-danger' : 'bg-success'}">
                    ${p.currentStock}
                </span>
            </td>
            <td>
                <div class="dropdown">
                    <button class="btn btn-sm btn-outline-secondary" type="button" data-bs-toggle="dropdown" data-bs-boundary="viewport" data-bs-strategy="fixed" aria-expanded="false" title="Vitendo">
                        <i class="bi bi-three-dots-vertical"></i>
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end">
                        <li><a class="dropdown-item text-success" href="#" onclick="event.preventDefault();showStockInModal('${p.id}')"><i class="bi bi-plus-circle me-2"></i>Ongeza Stock</a></li>
                        <li><a class="dropdown-item" href="#" onclick="event.preventDefault();editProduct('${p.id}')"><i class="bi bi-pencil me-2"></i>Hariri</a></li>
                        <li><hr class="dropdown-divider"></li>
                        <li><a class="dropdown-item text-danger" href="#" onclick="event.preventDefault();deleteProduct('${p.id}')"><i class="bi bi-trash me-2"></i>Futa</a></li>
                    </ul>
                </div>
            </td>
        </tr>`;
    }).join('');

    renderPagination('productsPagination', page, totalPages, renderProductsTable);
}

function updateProductMarginPreview() {
    const buy = parseFloat(document.getElementById('productCostPrice')?.value || '0') || 0;
    const jumla = parseFloat(document.getElementById('productWholesalePrice')?.value || '0') || 0;
    const sell = parseFloat(document.getElementById('productRetailPrice')?.value || '0') || 0;
    const jumlaEl = document.getElementById('productJumlaMarginPreview');
    const el = document.getElementById('productMarginPreview');
    if (jumlaEl) jumlaEl.value = formatCurrency(jumla - buy);
    if (el) el.value = formatCurrency(sell - buy);
}

async function saveProduct() {
    const form = document.getElementById('productForm');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    
    const productId = document.getElementById('productId').value;
    const url = productId ? `/api/products/${productId}` : '/api/products';
    const method = productId ? 'PUT' : 'POST';
    
    const result = await api(url, { method, body: JSON.stringify(data) });
    
    if (result.success) {
        showToast(result.message);
        bootstrap.Modal.getInstance(document.getElementById('productModal')).hide();
        form.reset();
        updateProductMarginPreview();
        await loadProducts();
    } else {
        showToast(result.message, 'danger');
    }
}

async function showAddProductModal() {
    try {
        document.getElementById('productId').value = '';
        document.getElementById('productForm').reset();
        document.getElementById('productModalLabel').textContent = 'Ongeza Bidhaa';
        updateProductMarginPreview();
        
        // Load categories first (synchronous)
        loadCategoryOptions('productCategory');
        
        // Load suppliers (async)
        await loadSupplierOptions('productSupplier');
        
        const modalElement = document.getElementById('productModal');
        const modal = new bootstrap.Modal(modalElement);
        modal.show();
    } catch (error) {
        console.error('Error opening product modal:', error);
        showToast('Hitilafu katika kufungua fomu ya bidhaa', 'danger');
    }
}

async function editProduct(id) {
    const product = products.find(p => p.id === id);
    if (!product) return;
    
    document.getElementById('productId').value = product.id;
    document.getElementById('productName').value = product.name;
    document.getElementById('productSku').value = product.sku;
    document.getElementById('productBarcode').value = product.barcode;
    const costEl = document.getElementById('productCostPrice');
    if (costEl) costEl.value = product.costPrice ?? 0;
    document.getElementById('productWholesalePrice').value = product.wholesalePrice ?? 0;
    document.getElementById('productRetailPrice').value = product.retailPrice;
    document.getElementById('productUnit').value = product.unit;
    document.getElementById('productMinStock').value = product.minStock;
    document.getElementById('productDescription').value = product.description || '';
    updateProductMarginPreview();
    
    await loadCategoryOptions('productCategory');
    await loadSupplierOptions('productSupplier');
    
    document.getElementById('productCategory').value = product.categoryId;
    document.getElementById('productSupplier').value = product.supplierId || '';
    
    document.getElementById('productModalLabel').textContent = 'Hariri Bidhaa';
    new bootstrap.Modal(document.getElementById('productModal')).show();
}

async function deleteProduct(id) {
    if (!confirm('Una uhakika unataka kufuta bidhaa hii?')) return;
    
    const result = await api(`/api/products/${id}`, { method: 'DELETE' });
    if (result.success) {
        showToast(result.message);
        await loadProducts();
    } else {
        showToast(result.message, 'danger');
    }
}

// =========================
// CATEGORIES
// =========================
async function loadCategories() {
    const result = await api('/api/categories');
    if (result.success) {
        categories = result.data;
    }
}

async function loadCategoriesList() {
    await loadCategories();
    allCategories = [...categories]; // Store original data for search
    
    renderCategoriesTable();
}

function filterCategoriesTable() {
    const searchInput = document.getElementById('categoriesSearchInput');
    if (!searchInput || !allCategories) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        categories = [...allCategories];
    } else {
        categories = allCategories.filter(c => {
            const searchText = `${c.name || ''} ${c.description || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
    }

    categoriesCurrentPage = 1;
    renderCategoriesTable(1);
}

function renderCategoriesTable(page = categoriesCurrentPage) {
    const tbody = document.getElementById('categoriesTableBody');
    if (!tbody) return;

    categoriesCurrentPage = page;
    const totalPages = Math.max(1, Math.ceil(categories.length / CATEGORIES_PAGE_LIMIT));
    const start = (page - 1) * CATEGORIES_PAGE_LIMIT;
    const pageItems = categories.slice(start, start + CATEGORIES_PAGE_LIMIT);

    if (pageItems.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Hakuna matokeo yaliyopatikana</td></tr>';
        renderPagination('categoriesPagination', 1, 1, renderCategoriesTable);
        return;
    }

    tbody.innerHTML = pageItems.map(c => `
        <tr>
            <td>${c.name}</td>
            <td>${c.description || '-'}</td>
            <td>
                <span class="status-dot ${c.status === 'active' ? 'active' : 'inactive'}"></span>
                ${c.status === 'active' ? 'Active' : 'Inactive'}
            </td>
            <td>
                <button class="btn btn-sm btn-primary btn-icon me-1" onclick="editCategory('${c.id}')" title="Hariri">
                    <i class="bi bi-pencil"></i>
                </button>
                <button class="btn btn-sm btn-danger btn-icon" onclick="deleteCategory('${c.id}')" title="Futa">
                    <i class="bi bi-trash"></i>
                </button>
            </td>
        </tr>
    `).join('');

    renderPagination('categoriesPagination', page, totalPages, renderCategoriesTable);
}

function loadCategoryOptions(selectId) {
    const select = document.getElementById(selectId);
    if (!select) return;
    
    select.innerHTML = '<option value="">Chagua Kategoria</option>' + 
        categories.filter(c => c.status === 'active').map(c => 
            `<option value="${c.id}">${c.name}</option>`
        ).join('');
}

async function saveCategory() {
    const form = document.getElementById('categoryForm');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    
    const categoryId = document.getElementById('categoryId').value;
    const url = categoryId ? `/api/categories/${categoryId}` : '/api/categories';
    const method = categoryId ? 'PUT' : 'POST';
    
    const result = await api(url, { method, body: JSON.stringify(data) });
    
    if (result.success) {
        showToast(result.message);
        bootstrap.Modal.getInstance(document.getElementById('categoryModal')).hide();
        form.reset();
        await loadCategoriesList();
    } else {
        showToast(result.message, 'danger');
    }
}

function showAddCategoryModal() {
    document.getElementById('categoryId').value = '';
    document.getElementById('categoryForm').reset();
    document.getElementById('categoryModalLabel').textContent = 'Ongeza Kategoria';
    new bootstrap.Modal(document.getElementById('categoryModal')).show();
}

function editCategory(id) {
    const category = categories.find(c => c.id === id);
    if (!category) return;
    
    document.getElementById('categoryId').value = category.id;
    document.getElementById('categoryName').value = category.name;
    document.getElementById('categoryDescription').value = category.description || '';
    document.getElementById('categoryStatus').value = category.status;
    
    document.getElementById('categoryModalLabel').textContent = 'Hariri Kategoria';
    new bootstrap.Modal(document.getElementById('categoryModal')).show();
}

async function deleteCategory(id) {
    if (!confirm('Una uhakika unataka kufuta kategoria hii?')) return;
    
    const result = await api(`/api/categories/${id}`, { method: 'DELETE' });
    if (result.success) {
        showToast(result.message);
        await loadCategoriesList();
    } else {
        showToast(result.message, 'danger');
    }
}

// =========================
// STOCK
// =========================
async function loadStock() {
    const result = await api('/api/stock');
    if (!result.success) return;
    
    // Group stock by product
    const stockByProduct = {};
    result.data.filter(s => s.type === 'in').forEach(s => {
        if (!stockByProduct[s.productId]) {
            stockByProduct[s.productId] = {
                productId: s.productId,
                productName: s.productName,
                unit: s.unit,
                quantity: 0,
                batches: []
            };
        }
        stockByProduct[s.productId].quantity += s.quantity;
        stockByProduct[s.productId].batches.push(s);
    });
    
    const stockData = Object.values(stockByProduct);
    allStock = [...stockData]; // Store original data for search
    
    renderStockTable();
}

function filterStockTable() {
    const searchInput = document.getElementById('stockSearchInput');
    if (!searchInput || !allStock) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        stockCurrentPage = 1;
        renderStockTableWithData(allStock, 1);
    } else {
        const filtered = allStock.filter(s => {
            const searchText = `${s.productName || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
        stockCurrentPage = 1;
        renderStockTableWithData(filtered, 1);
    }
}

function renderStockTable() {
    renderStockTableWithData(allStock, stockCurrentPage);
}

function renderStockTableWithData(stockData, page = stockCurrentPage) {
    const tbody = document.getElementById('stockTableBody');
    if (!tbody) return;

    stockCurrentPage = page;
    const totalPages = Math.max(1, Math.ceil((stockData || []).length / STOCK_PAGE_LIMIT));
    const start = (page - 1) * STOCK_PAGE_LIMIT;
    const pageItems = (stockData || []).slice(start, start + STOCK_PAGE_LIMIT);

    if (pageItems.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Hakuna matokeo yaliyopatikana</td></tr>';
        renderPagination('stockPagination', 1, 1, (p) => renderStockTableWithData(stockData, p));
        return;
    }

    tbody.innerHTML = pageItems.map(s => `
        <tr>
            <td>${s.productName}</td>
            <td>${s.quantity} ${s.unit}</td>
            <td>${s.batches.length}</td>
            <td>
                <button class="btn btn-sm btn-success btn-icon" onclick="showStockInModal('${s.productId}')" title="Stock In">
                    <i class="bi bi-plus"></i>
                </button>
            </td>
        </tr>
    `).join('');

    renderPagination('stockPagination', page, totalPages, (p) => renderStockTableWithData(stockData, p));
}

async function saveStockIn() {
    const form = document.getElementById('stockInForm');
    const productId = document.getElementById('stockProductId').value;
    
    if (!productId) {
        showToast('Tafadhali chagua bidhaa', 'danger');
        return;
    }
    
    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    data.productId = productId; // Ensure productId is set
    if (!data.supplierId) delete data.supplierId;
    
    const result = await api('/api/stock/in', { 
        method: 'POST', 
        body: JSON.stringify(data) 
    });
    
    if (result.success) {
        showToast(result.message);
        bootstrap.Modal.getInstance(document.getElementById('stockInModal')).hide();
        form.reset();
        document.getElementById('stockProductId').value = '';
        document.getElementById('stockProductSearch').value = '';
        await loadStock();
    } else {
        showToast(result.message, 'danger');
    }
}

async function showStockInModal(productId = '') {
    document.getElementById('stockInForm').reset();
    document.getElementById('stockProductId').value = '';
    document.getElementById('stockProductSearch').value = '';
    document.getElementById('stockInProductList').innerHTML = '';
    document.getElementById('stockInProductList').style.display = 'none';
    
    // Ensure products are loaded
    if (!products || products.length === 0) {
        await loadProducts();
    }

    await loadSupplierOptions('stockInSupplier');
    
    // If productId is provided, pre-select it
    if (productId) {
        const product = products.find(p => p.id === productId);
        if (product) {
            document.getElementById('stockProductId').value = product.id;
            document.getElementById('stockProductSearch').value = `${product.name} (${product.currentStock || 0} ${product.unit || 'pcs'})`;
            if (product.supplierId) {
                document.getElementById('stockInSupplier').value = product.supplierId;
            }
        }
    }
    
    new bootstrap.Modal(document.getElementById('stockInModal')).show();
}

let stockInProducts = [];

function showStockInProductList() {
    const list = document.getElementById('stockInProductList');
    if (list && list.innerHTML.trim() !== '') {
        list.style.display = 'block';
    }
}

function hideStockInProductList() {
    const list = document.getElementById('stockInProductList');
    if (list) {
        list.style.display = 'none';
    }
}

function filterStockInProducts(searchTerm) {
    const list = document.getElementById('stockInProductList');
    const hiddenInput = document.getElementById('stockProductId');
    if (!list || !hiddenInput) return;
    
    // If search is cleared, clear selection
    if (!searchTerm || searchTerm.trim() === '') {
        hiddenInput.value = '';
        list.innerHTML = '';
        list.style.display = 'none';
        return;
    }
    
    const term = searchTerm.toLowerCase().trim();
    
    // Filter active products
    const activeProducts = products.filter(p => p.status === 'active');
    
    // Filter by search term
    const filtered = activeProducts.filter(p => {
        const searchText = `${p.name || ''} ${p.sku || ''}`.toLowerCase();
        return searchText.includes(term);
    });
    
    stockInProducts = filtered;
    
    if (filtered.length === 0) {
        list.innerHTML = '<div class="dropdown-item-text text-muted">Hakuna bidhaa zilizopatikana</div>';
        list.style.display = 'block';
        return;
    }
    
    // Show filtered products (limit to 10 for performance)
    list.innerHTML = filtered.slice(0, 20).map(p => `
        <a class="dropdown-item" href="#" onclick="selectStockInProduct('${p.id}', '${(p.name || '').replace(/'/g, "\\'")}', '${p.currentStock || 0}', '${p.unit || 'pcs'}'); return false;">
            <div class="fw-bold">${p.name}</div>
            <small class="text-muted">SKU: ${p.sku || 'N/A'} | Stock: ${p.currentStock || 0} ${p.unit || 'pcs'}</small>
        </a>
    `).join('');
    
    list.style.display = 'block';
}

function selectStockInProduct(productId, productName, currentStock, unit) {
    document.getElementById('stockProductId').value = productId;
    document.getElementById('stockProductSearch').value = `${productName} (${currentStock} ${unit})`;
    document.getElementById('stockInProductList').style.display = 'none';
}

// =========================
// SUPPLIERS
// =========================
async function loadSuppliers() {
    const result = await api('/api/suppliers');
    if (!result.success) {
        console.error('Failed to load suppliers:', result.message);
        suppliers = [];
        return;
    }
    
    const suppliersData = result.data || [];
    allSuppliers = [...suppliersData]; // Store original data for search
    
    // If there's an active search filter, apply it
    const searchInput = document.getElementById('suppliersSearchInput');
    if (searchInput && searchInput.value.trim() !== '') {
        // Apply existing search filter
        filterSuppliersTable();
        return;
    }
    
    // Otherwise, show all suppliers
    suppliers = [...suppliersData];
    renderSuppliersTable();
}

function filterSuppliersTable() {
    const searchInput = document.getElementById('suppliersSearchInput');
    if (!searchInput || !allSuppliers) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        suppliers = [...allSuppliers];
    } else {
        suppliers = allSuppliers.filter(s => {
            const searchText = `${s.name || ''} ${s.phone || ''} ${s.email || ''} ${s.maelezo || ''} ${s.address || ''} ${s.notes || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
    }
    
    renderSuppliersTable();
}

function renderSuppliersTable() {
    const tbody = document.getElementById('suppliersTableBody');
    if (!tbody) return;
    
    if (suppliers.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Hakuna matokeo yaliyopatikana</td></tr>';
        return;
    }
    
    tbody.innerHTML = suppliers.map(s => {
        const jumla = Number(s.purchasesTotal ?? s.purchases_total ?? 0) || 0;
        const paid = Number(s.paymentsTotal ?? s.payments_total ?? 0) || 0;
        const reportedDebt = Number(s.openDebt ?? s.open_debt ?? 0) || 0;
        const debtBalance = Math.max(reportedDebt, Math.max(0, jumla - paid));
        const hasDebt = debtBalance > 0.009;
        const supplierNameEscaped = (s.name || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const maelezo = s.maelezo || s.address || s.notes || '—';
        const purchasesCount = s.purchasesCount ?? s.purchases_count ?? 0;
        const lastAt = s.lastPurchasedAt || s.last_purchased_at;
        
        return `
        <tr class="supplier-row-clickable align-middle" data-supplier-id="${s.id}" role="button" tabindex="0" title="Bofya kuona taarifa">
            <td><span class="supplier-name-link">${escapeHtml(s.name || '')}</span></td>
            <td>${escapeHtml(s.phone || '—')}</td>
            <td class="small text-muted" style="max-width:180px;">${escapeHtml(maelezo)}</td>
            <td>${purchasesCount}</td>
            <td>${formatCurrency(jumla)}</td>
            <td>${formatCurrency(paid)}</td>
            <td>
                ${hasDebt ? `<span class="badge bg-warning">${formatCurrency(debtBalance)}</span>` : '<span class="badge bg-success">Hakuna Deni</span>'}
            </td>
            <td class="small">${lastAt ? formatDate(lastAt) : '—'}</td>
            <td onclick="event.stopPropagation()">
                <div class="d-flex flex-wrap gap-1 justify-content-end align-items-center">
                    ${hasDebt ? `<button type="button" class="btn btn-sm btn-success" title="Lipa deni" onclick="event.stopPropagation();showSupplierPaymentModal('${s.id}','${supplierNameEscaped}',${debtBalance})"><i class="bi bi-cash-coin me-1"></i>Lipa</button>` : ''}
                <div class="dropdown dropup">
                    <button class="btn btn-sm btn-outline-secondary" type="button" data-bs-toggle="dropdown" data-bs-boundary="viewport" data-bs-display="static" aria-expanded="false" title="Vitendo" onclick="event.stopPropagation()">
                        <i class="bi bi-three-dots-vertical"></i>
                    </button>
                    <ul class="dropdown-menu dropdown-menu-end">
                        <li><a class="dropdown-item" href="#" onclick="event.preventDefault();event.stopPropagation();openSupplierStatement('${s.id}')"><i class="bi bi-bank me-2"></i>Taarifa</a></li>
                        ${hasDebt ? `<li><a class="dropdown-item text-success" href="#" onclick="event.preventDefault();event.stopPropagation();showSupplierPaymentModal('${s.id}','${supplierNameEscaped}',${debtBalance})"><i class="bi bi-cash-coin me-2"></i>Lipa</a></li>` : ''}
                        <li><a class="dropdown-item" href="#" onclick="event.preventDefault();event.stopPropagation();editSupplier('${s.id}')"><i class="bi bi-pencil me-2"></i>Hariri</a></li>
                        <li><hr class="dropdown-divider"></li>
                        <li><a class="dropdown-item text-danger" href="#" onclick="event.preventDefault();event.stopPropagation();deleteSupplier('${s.id}')"><i class="bi bi-trash me-2"></i>Futa</a></li>
                    </ul>
                    </div>
                </div>
            </td>
        </tr>
        `;
    }).join('') || '<tr><td colspan="9" class="text-center text-muted">Hakuna wasambazaji</td></tr>';

    setupSuppliersTableClick();
}

function setupSuppliersTableClick() {
    const tbody = document.getElementById('suppliersTableBody');
    if (!tbody || tbody.dataset.clickBound === '1') return;
    tbody.dataset.clickBound = '1';

    tbody.addEventListener('click', (e) => {
        if (e.target.closest('[data-bs-toggle="dropdown"], .dropdown, .dropdown-menu, button, a')) {
            e.stopPropagation();
            return;
        }
        const row = e.target.closest('tr[data-supplier-id]');
        if (!row) return;
        e.preventDefault();
        openSupplierStatement(row.dataset.supplierId);
    });

    tbody.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const row = e.target.closest('tr[data-supplier-id]');
        if (!row) return;
        e.preventDefault();
        openSupplierStatement(row.dataset.supplierId);
    });
}

function escapeHtml(text) {
    if (text == null) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function removeSupplierStockModal() {
    const existingModal = document.getElementById('supplierStockModal');
    if (existingModal) {
        const instance = bootstrap.Modal.getInstance(existingModal);
        if (instance) {
            instance.hide();
            instance.dispose();
        }
        existingModal.remove();
    }
    document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
    document.body.classList.remove('modal-open');
    document.body.style.removeProperty('overflow');
    document.body.style.removeProperty('padding-right');
}

async function loadSupplierOptions(selectId) {
    const select = document.getElementById(selectId);
    if (!select) {
        console.error('Supplier select element not found:', selectId);
        return;
    }
    
    // Ensure suppliers are loaded before populating dropdown
    if (!suppliers || suppliers.length === 0) {
        await loadSuppliers();
    }
    
    // Filter active suppliers
    const activeSuppliers = suppliers.filter(s => s.status === 'active');
    
    // Populate dropdown
    if (activeSuppliers.length === 0) {
        select.innerHTML = '<option value="">Hakuna wasambazaji (Ongeza msambazaji kwanza)</option>';
    } else {
        select.innerHTML = '<option value="">Chagua Msambazaji</option>' + 
            activeSuppliers.map(s => 
                `<option value="${s.id}">${s.name}</option>`
            ).join('');
    }
}

async function saveSupplier() {
    const form = document.getElementById('supplierForm');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    
    const supplierId = document.getElementById('supplierId').value;
    const url = supplierId ? `/api/suppliers/${supplierId}` : '/api/suppliers';
    const method = supplierId ? 'PUT' : 'POST';
    
    const result = await api(url, { method, body: JSON.stringify(data) });
    
    if (result.success) {
        showToast(result.message);
        bootstrap.Modal.getInstance(document.getElementById('supplierModal')).hide();
        form.reset();
        await loadSuppliers();
    } else {
        showToast(result.message, 'danger');
    }
}

function showAddSupplierModal() {
    document.getElementById('supplierId').value = '';
    document.getElementById('supplierForm').reset();
    document.getElementById('supplierModalLabel').textContent = 'Ongeza Msambazaji';
    new bootstrap.Modal(document.getElementById('supplierModal')).show();
}

function editSupplier(id) {
    const supplier = suppliers.find(s => s.id === id);
    if (!supplier) return;

    document.getElementById('supplierId').value = supplier.id;
    document.getElementById('supplierName').value = supplier.name || '';
    document.getElementById('supplierPhone').value = supplier.phone || '';
    document.getElementById('supplierAddress').value = supplier.address || '';
    document.getElementById('supplierStatus').value = supplier.status || 'active';

    document.getElementById('supplierModalLabel').textContent = 'Hariri Msambazaji';
    new bootstrap.Modal(document.getElementById('supplierModal')).show();
}

function editSupplierFromStockModal() {
    if (!currentSupplierStockHistoryId) return;
    const supplierId = currentSupplierStockHistoryId;
    const stockModal = document.getElementById('supplierStockModal');
    if (stockModal) {
        const instance = bootstrap.Modal.getInstance(stockModal);
        if (instance) instance.hide();
    }
    editSupplier(supplierId);
}

async function deleteSupplier(id) {
    if (!confirm('Una uhakika unataka kufuta msambazaji huyu?')) return;
    
    // Show password confirmation modal
    pendingDeleteAction = {
        type: 'supplier',
        id: id,
        callback: async (password) => {
            const result = await api(`/api/suppliers/${id}`, { 
                method: 'DELETE',
                body: JSON.stringify({ adminPassword: password })
            });
            if (result.success) {
                showToast(result.message);
                await loadSuppliers();
            } else {
                showToast(result.message, 'danger');
            }
        }
    };
    
    document.getElementById('passwordConfirmInput').value = '';
    new bootstrap.Modal(document.getElementById('passwordConfirmModal')).show();
}

let currentSupplierStockHistoryId = null;

async function viewSupplierStockHistory(supplierId, startDate = '', endDate = '') {
    if (!supplierId) return;
    currentSupplierStockHistoryId = supplierId;

    try {
        let url = `/api/suppliers/${encodeURIComponent(supplierId)}/stock-history`;
        const params = [];
        if (startDate) params.push(`startDate=${encodeURIComponent(startDate)}`);
        if (endDate) params.push(`endDate=${encodeURIComponent(endDate)}`);
        if (params.length) url += '?' + params.join('&');

        const result = await api(url);
        if (!result.success || !result.data || !result.data.supplier) {
            showToast(result.message || 'Imeshindwa kupakia historia ya stock', 'danger');
            return;
        }

        const data = result.data;
        const entries = Array.isArray(data.entries) ? data.entries : [];
        const summary = data.summary || { totalDeliveries: 0, totalQuantity: 0, totalValue: 0 };
        window.currentSupplierStockHistoryData = { ...data, entries, summary };

        const sourceLabel = (source, invoice) => {
            if (source === 'purchase') return `Manunuzi${invoice ? ` (${invoice})` : ''}`;
            return 'Stock In';
        };

        const canManageStock = currentUser && ['admin', 'storekeeper'].includes(currentUser.role);
        const actionCol = canManageStock ? '<th>Vitendo</th>' : '';
        const actionFooterCol = canManageStock ? '<td></td>' : '';

        const rowsHtml = entries.length
            ? entries.map(e => {
                const actions = canManageStock ? `
                    <td class="text-nowrap" onclick="event.stopPropagation()">
                        <button type="button" class="btn btn-sm btn-outline-primary btn-icon me-1" title="Hariri" onclick="event.stopPropagation();editStockEntry('${e.id}')">
                            <i class="bi bi-pencil"></i>
                        </button>
                        <button type="button" class="btn btn-sm btn-outline-danger btn-icon" title="Futa" onclick="event.stopPropagation();deleteStockEntry('${e.id}')">
                            <i class="bi bi-trash"></i>
                        </button>
                    </td>
                ` : '';
                return `
                <tr>
                    <td>${formatDate(e.date)}</td>
                    <td>${escapeHtml(e.productName)}</td>
                    <td>${e.quantity} ${escapeHtml(e.unit)}</td>
                    <td>${escapeHtml(e.batchNumber)}</td>
                    <td>${formatCurrency(e.costPrice)}</td>
                    <td>${formatCurrency(e.lineTotal)}</td>
                    <td><span class="badge ${e.source === 'purchase' ? 'bg-info' : 'bg-secondary'}">${escapeHtml(sourceLabel(e.source, e.invoiceNumber))}</span></td>
                    ${actions}
                </tr>
            `;
            }).join('')
            : `<tr><td colspan="${canManageStock ? 8 : 7}" class="text-muted text-center">Hakuna stock iliyopokelewa kutoka msambazaji huyu</td></tr>`;

        removeSupplierStockModal();

        const editSupplierBtn = canManageStock
            ? `<button type="button" class="btn btn-sm btn-outline-primary me-2" onclick="editSupplierFromStockModal()"><i class="bi bi-pencil me-1"></i>Hariri Msambazaji</button>`
            : '';

        const modalHtml = `
        <div class="modal fade" id="supplierStockModal" tabindex="-1">
            <div class="modal-dialog modal-xl">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title">Historia ya Stock - ${escapeHtml(data.supplier.name)}</h5>
                        <div class="d-flex align-items-center">
                            ${editSupplierBtn}
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                    </div>
                    <div class="modal-body">
                        <div class="row mb-4">
                            <div class="col-md-4">
                                <h6>Msambazaji</h6>
                                <p class="mb-0 fw-semibold">${escapeHtml(data.supplier.name)}</p>
                                <p class="text-muted mb-0">${escapeHtml(data.supplier.phone || '')}</p>
                                <p class="text-muted">${escapeHtml(data.supplier.address || '')}</p>
                            </div>
                            <div class="col-md-4">
                                <h6>Jumla ya Uwasilishaji</h6>
                                <p class="mb-0 fs-5">${summary.totalDeliveries}</p>
                            </div>
                            <div class="col-md-4">
                                <h6>Jumla ya Thamani</h6>
                                <p class="mb-0 fs-5">${formatCurrency(summary.totalValue)}</p>
                            </div>
                        </div>

                        <div class="row g-2 mb-3 align-items-end">
                            <div class="col-md-4">
                                <label class="form-label mb-1 small">Tarehe Kuanzia</label>
                                <input type="date" class="form-control form-control-sm" id="supplierStockStartDate" value="${escapeHtml(startDate)}">
                            </div>
                            <div class="col-md-4">
                                <label class="form-label mb-1 small">Tarehe Mwisho</label>
                                <input type="date" class="form-control form-control-sm" id="supplierStockEndDate" value="${escapeHtml(endDate)}">
                            </div>
                            <div class="col-md-4">
                                <button type="button" class="btn btn-sm btn-primary" onclick="filterSupplierStockHistory()">
                                    <i class="bi bi-funnel me-1"></i>Chuja
                                </button>
                            </div>
                        </div>

                        <div class="table-responsive">
                            <table class="table table-sm table-hover">
                                <thead>
                                    <tr>
                                        <th>Tarehe</th>
                                        <th>Bidhaa</th>
                                        <th>Kiasi</th>
                                        <th>Batch</th>
                                        <th>Bei</th>
                                        <th>Jumla</th>
                                        <th>Chanzo</th>
                                        ${actionCol}
                                    </tr>
                                </thead>
                                <tbody>
                                    ${rowsHtml}
                                </tbody>
                                ${entries.length > 0 ? `
                                <tfoot>
                                    <tr class="fw-bold">
                                        <td colspan="2">Jumla</td>
                                        <td>${summary.totalQuantity}</td>
                                        <td colspan="2"></td>
                                        <td>${formatCurrency(summary.totalValue)}</td>
                                        <td></td>
                                        ${actionFooterCol}
                                    </tr>
                                </tfoot>
                                ` : ''}
                            </table>
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-outline-success" onclick="downloadSupplierStockCsv()">
                            <i class="bi bi-file-earmark-spreadsheet me-1"></i>Pakua CSV
                        </button>
                        <button type="button" class="btn btn-outline-danger" onclick="downloadSupplierStockPdf()">
                            <i class="bi bi-file-earmark-pdf me-1"></i>Pakua PDF
                        </button>
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Funga</button>
                    </div>
                </div>
            </div>
        </div>
    `;

        document.body.insertAdjacentHTML('beforeend', modalHtml);
        new bootstrap.Modal(document.getElementById('supplierStockModal')).show();
    } catch (error) {
        console.error('viewSupplierStockHistory', error);
        showToast('Hitilafu katika kuonyesha historia ya stock', 'danger');
    }
}

function filterSupplierStockHistory() {
    if (!currentSupplierStockHistoryId) return;
    const startDate = document.getElementById('supplierStockStartDate')?.value || '';
    const endDate = document.getElementById('supplierStockEndDate')?.value || '';
    viewSupplierStockHistory(currentSupplierStockHistoryId, startDate, endDate);
}

function downloadSupplierStockPdf() {
    if (!currentSupplierStockHistoryId) return;
    const startDate = document.getElementById('supplierStockStartDate')?.value || '';
    const endDate = document.getElementById('supplierStockEndDate')?.value || '';
    let url = `/api/suppliers/${currentSupplierStockHistoryId}/stock-report`;
    const params = [];
    if (startDate) params.push(`startDate=${startDate}`);
    if (endDate) params.push(`endDate=${endDate}`);
    if (params.length) url += '?' + params.join('&');
    window.open(url, '_blank');
}

function downloadSupplierStockCsv() {
    const data = window.currentSupplierStockHistoryData;
    if (!data) {
        showToast('Hakuna data ya ku-export', 'danger');
        return;
    }

    const startDate = document.getElementById('supplierStockStartDate')?.value || '';
    const endDate = document.getElementById('supplierStockEndDate')?.value || '';
    const sourceLabel = (source, invoice) => {
        if (source === 'purchase') return `Manunuzi${invoice ? ` (${invoice})` : ''}`;
        return 'Stock In';
    };

    let csv = '\uFEFF';
    csv += 'RIPOTI YA STOCK KUTOKA MSAMBAZAJI\n';
    csv += `Msambazaji,${data.supplier.name}\n`;
    if (data.supplier.phone) csv += `Simu,${data.supplier.phone}\n`;
    if (data.supplier.address) csv += `Mahali,${data.supplier.address}\n`;
    csv += `Kipindi,${startDate && endDate ? `${startDate} - ${endDate}` : 'Muda wote'}\n`;
    csv += `Tarehe ya Kuunda,${formatDateTime(new Date())}\n\n`;

    csv += 'MUHTASARI\n';
    csv += `Jumla ya Uwasilishaji,${data.summary.totalDeliveries}\n`;
    csv += `Jumla ya Kiasi,${data.summary.totalQuantity}\n`;
    csv += `Jumla ya Thamani,${data.summary.totalValue}\n\n`;

    csv += 'ORODHA YA STOCK\n';
    csv += 'Tarehe,Bidhaa,Kiasi,Kipimo,Batch,Bei,Jumla,Chanzo\n';

    data.entries.forEach(e => {
        csv += `"${formatDate(e.date)}","${e.productName}",${e.quantity},"${e.unit}","${e.batchNumber}",${e.costPrice},${e.lineTotal},"${sourceLabel(e.source, e.invoiceNumber)}"\n`;
    });

    const safeName = (data.supplier.name || 'msambazaji').replace(/[^a-zA-Z0-9-_]/g, '_');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Stock_${safeName}_${startDate || 'zote'}_${endDate || 'zote'}.csv`;
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

function editStockEntry(entryId) {
    const data = window.currentSupplierStockHistoryData;
    if (!data) return;

    const entry = data.entries.find(e => e.id === entryId);
    if (!entry) {
        showToast('Stock haipatikani', 'danger');
        return;
    }

    document.getElementById('stockEntryId').value = entry.id;
    document.getElementById('stockEntryProductName').value = entry.productName || '';
    document.getElementById('stockEntryQuantity').value = entry.quantity || '';
    document.getElementById('stockEntryBatchNumber').value = entry.batchNumber && entry.batchNumber !== '-' ? entry.batchNumber : '';
    document.getElementById('stockEntryExpiryDate').value = entry.expiryDate ? entry.expiryDate.split('T')[0] : '';
    document.getElementById('stockEntryCostPrice').value = entry.costPrice || 0;
    document.getElementById('stockEntryNotes').value = entry.notes || '';

    document.getElementById('stockEntryModalLabel').textContent = 'Hariri Stock';
    new bootstrap.Modal(document.getElementById('stockEntryModal')).show();
}

async function saveStockEntry() {
    const entryId = document.getElementById('stockEntryId').value;
    if (!entryId) return;

    const data = {
        quantity: document.getElementById('stockEntryQuantity').value,
        batchNumber: document.getElementById('stockEntryBatchNumber').value,
        expiryDate: document.getElementById('stockEntryExpiryDate').value || null,
        costPrice: document.getElementById('stockEntryCostPrice').value,
        notes: document.getElementById('stockEntryNotes').value
    };

    const result = await api(`/api/stock/${entryId}`, {
        method: 'PUT',
        body: JSON.stringify(data)
    });

    if (result.success) {
        showToast(result.message);
        bootstrap.Modal.getInstance(document.getElementById('stockEntryModal')).hide();
        const startDate = document.getElementById('supplierStockStartDate')?.value || '';
        const endDate = document.getElementById('supplierStockEndDate')?.value || '';
        if (currentSupplierStockHistoryId) {
            await viewSupplierStockHistory(currentSupplierStockHistoryId, startDate, endDate);
        }
        await loadStock();
        await loadProducts();
    } else {
        showToast(result.message, 'danger');
    }
}

function deleteStockEntry(entryId) {
    if (!entryId) return;
    if (!confirm('Una uhakika unataka kufuta stock hii? Kitendo hiki hakiwezi kutenduliwa.')) return;

    pendingDeleteAction = {
        type: 'stock',
        id: entryId,
        callback: async (password) => {
            const result = await api(`/api/stock/${entryId}`, {
                method: 'DELETE',
                body: JSON.stringify({ adminPassword: password })
            });
            if (result.success) {
                showToast(result.message);
                const startDate = document.getElementById('supplierStockStartDate')?.value || '';
                const endDate = document.getElementById('supplierStockEndDate')?.value || '';
                if (currentSupplierStockHistoryId) {
                    await viewSupplierStockHistory(currentSupplierStockHistoryId, startDate, endDate);
                }
                await loadStock();
                await loadProducts();
            } else {
                showToast(result.message, 'danger');
            }
        }
    };

    document.getElementById('passwordConfirmInput').value = '';
    new bootstrap.Modal(document.getElementById('passwordConfirmModal')).show();
}

function showSupplierPaymentModal(supplierId, supplierName, currentDebt) {
    document.getElementById('supplierPaymentSupplierId').value = supplierId;
    document.getElementById('supplierPaymentSupplierName').value = supplierName;
    document.getElementById('supplierPaymentCurrentDebt').value = formatCurrency(currentDebt);
    document.getElementById('supplierPaymentAmount').value = '';
    document.getElementById('supplierPaymentAmount').max = currentDebt;
    document.getElementById('supplierPaymentMethod').value = 'cash';
    document.getElementById('supplierPaymentMethodOther').style.display = 'none';
    document.getElementById('supplierPaymentMethodOther').value = '';
    document.getElementById('supplierPaymentReference').value = '';
    document.getElementById('supplierPaymentNotes').value = '';
    const receiptInput = document.getElementById('supplierPaymentReceipt');
    if (receiptInput) receiptInput.value = '';
    
    // Load payment methods
    populateSupplierPaymentMethods();
    
    new bootstrap.Modal(document.getElementById('supplierPaymentModal')).show();
}

function handleSupplierPaymentMethodChange() {
    const paymentMethod = document.getElementById('supplierPaymentMethod').value;
    const paymentMethodOther = document.getElementById('supplierPaymentMethodOther');
    
    if (paymentMethod === 'other') {
        paymentMethodOther.style.display = 'block';
        paymentMethodOther.required = true;
    } else {
        paymentMethodOther.style.display = 'none';
        paymentMethodOther.required = false;
        paymentMethodOther.value = '';
    }
}

async function populateSupplierPaymentMethods() {
    const paymentMethodSelect = document.getElementById('supplierPaymentMethod');
    if (!paymentMethodSelect) return;
    
    const paymentMethods = await loadPaymentMethods();
    const paymentMethodLabels = {
        'cash': 'Cash',
        'bank': 'Bank Transfer',
        'mpesa': 'M-Pesa',
        'airtel': 'Airtel Money',
        'tigo': 'Tigo Pesa',
        'halopesa': 'Halo Pesa'
    };
    
    function formatMethodName(method) {
        if (paymentMethodLabels[method]) {
            return paymentMethodLabels[method];
        }
        return method.split('_').map(word => 
            word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
        ).join(' ');
    }
    
    const currentValue = paymentMethodSelect.value;
    paymentMethodSelect.innerHTML = '';
    
    paymentMethods.forEach(method => {
        const option = document.createElement('option');
        option.value = method;
        option.textContent = formatMethodName(method);
        paymentMethodSelect.appendChild(option);
    });
    
    const otherOption = document.createElement('option');
    otherOption.value = 'other';
    otherOption.textContent = 'Nyingine';
    paymentMethodSelect.appendChild(otherOption);
    
    if (currentValue && Array.from(paymentMethodSelect.options).some(opt => opt.value === currentValue)) {
        paymentMethodSelect.value = currentValue;
    } else {
        paymentMethodSelect.value = 'cash';
    }
}

async function saveSupplierPayment() {
    const supplierId = document.getElementById('supplierPaymentSupplierId').value;
    const amount = parseFloat(document.getElementById('supplierPaymentAmount').value);
    const selectedMethod = document.getElementById('supplierPaymentMethod').value;
    const otherMethod = document.getElementById('supplierPaymentMethodOther').value.trim();
    const reference = document.getElementById('supplierPaymentReference').value;
    const notes = document.getElementById('supplierPaymentNotes').value;
    
    if (!supplierId || !amount || amount <= 0) {
        showToast('Jaza kiasi cha malipo', 'danger');
        return;
    }
    
    const currentDebtText = document.getElementById('supplierPaymentCurrentDebt').value;
    const currentDebt = parseFloat(currentDebtText.replace(/[^\d.]/g, '')) || 0;
    
    if (amount > currentDebt) {
        showToast(`Kiasi kinazidi deni. Deni ni: ${formatCurrency(currentDebt)}`, 'danger');
        return;
    }
    
    let paymentMethod = selectedMethod;
    if (selectedMethod === 'other') {
        if (!otherMethod) {
            showToast('Andika njia ya malipo', 'danger');
            return;
        }
        paymentMethod = otherMethod.toLowerCase().trim().replace(/\s+/g, '_');
    }
    
    const fd = new FormData();
    fd.append('supplier_id', supplierId);
    fd.append('amount', String(amount));
    fd.append('payment_method', paymentMethod);
    fd.append('reference', reference || `PAY-${Date.now()}`);
    fd.append('notes', notes || 'Malipo ya deni la msambazaji');
    const file = document.getElementById('supplierPaymentReceipt')?.files?.[0];
    if (file) fd.append('receipt', file);

    try {
        const res = await fetch('/api/suppliers/payments', {
        method: 'POST',
            body: fd,
            credentials: 'same-origin',
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.success === false) {
            const detail = json.errors && Object.values(json.errors).flat().filter(Boolean)[0];
            showToast(detail || json.message || 'Hitilafu katika kuingiza malipo', 'danger');
            return;
        }
        const newBalance = json.data?.new_balance ?? json.data?.newBalance ?? 0;
        showToast(`Malipo yameingizwa. Deni jipya: ${formatCurrency(newBalance)}`, 'success');
        bootstrap.Modal.getInstance(document.getElementById('supplierPaymentModal')).hide();
        document.getElementById('supplierPaymentForm').reset();
        const receiptInput = document.getElementById('supplierPaymentReceipt');
        if (receiptInput) receiptInput.value = '';
        const onDashboard = document.getElementById('page-dashboard')?.classList.contains('active')
            && currentUser?.role === 'super_admin';
        const onStatement = document.getElementById('page-supplier-statement')?.classList.contains('active');
        if (onDashboard) {
            await loadSuperAdminDashboard();
        } else if (onStatement && currentSupplierStatementId) {
            await loadSupplierStatement(
                currentSupplierStatementId,
                currentSupplierStatementPreset || 'month'
            );
            await loadSuppliers();
    } else {
            await loadSuppliers();
        }
    } catch (e) {
        showToast('Hitilafu ya mtandao', 'danger');
    }
}

function printDebtsStatement() {
    window.open('/api/debts/statement', '_blank', 'noopener');
}

// =========================
// MILL / Mashineni
// =========================
let millPosCart = [];
let millProductsCache = [];
let millBuyersCache = [];

function toggleMillCreditDays(kind) {
    if (kind === 'intake') {
        const wrap = document.getElementById('millIntakeCreditDaysWrap');
        const type = document.getElementById('millIntakePayType')?.value;
        if (wrap) wrap.style.display = type === 'credit' ? '' : 'none';
    } else {
        const wrap = document.getElementById('millSaleCreditDaysWrap');
        const type = document.getElementById('millPosPayType')?.value || document.getElementById('millSalePayType')?.value;
        if (wrap) wrap.style.display = type === 'credit' ? '' : 'none';
    }
}

function millList(result) {
    if (!result || result.success === false) return [];
    const d = result.data;
    if (Array.isArray(d)) return d;
    if (d && Array.isArray(d.data)) return d.data;
    return [];
}

async function loadMillPage() {
    await Promise.all([
        loadMillManunuzi(),
        loadMillBatches(),
        loadMillStoo(),
        loadMillMauzo(),
        loadMillBuyers(),
        loadMillDebts(),
    ]);
    renderMillPosShelf();
}

async function loadMillManunuzi() {
    const intakes = await api('/api/mill/intakes');
    const intakesBody = document.getElementById('millIntakesBody');
    if (!intakesBody) return;
    const intakeRows = millList(intakes);
    intakesBody.innerHTML = intakeRows.map((r) => `
        <tr>
            <td>${escHtml(r.agent_name || r.agentName || '—')}</td>
            <td>${Number(r.maize_kg || 0).toLocaleString()} kg</td>
            <td>${formatCurrency(r.total_cost || 0)}</td>
            <td>${escHtml(r.payment_type || '')}${r.credit_days ? ` (${r.credit_days}d)` : ''}</td>
            <td>${r.due_date ? formatDate(r.due_date) : '—'}</td>
            <td>${escHtml(r.status || '')}</td>
        </tr>
    `).join('') || '<tr><td colspan="6" class="text-muted text-center">Hakuna manunuzi</td></tr>';
}

async function loadMillBatches() {
    const batches = await api('/api/mill/batches');
    const batchesBody = document.getElementById('millBatchesBody');
    if (!batchesBody) return;
    const batchRows = millList(batches);
    batchesBody.innerHTML = batchRows.map((r) => `
        <tr>
            <td>${Number(r.maize_kg_used || 0).toLocaleString()} kg</td>
            <td>${Number(r.sembe_kg || 0).toLocaleString()} kg</td>
            <td>${Number(r.dona_kg || 0).toLocaleString()} kg</td>
            <td>${formatDateTime(r.created_at)}</td>
        </tr>
    `).join('') || '<tr><td colspan="4" class="text-muted text-center">Hakuna usagaji</td></tr>';
}

async function loadMillStoo() {
    const products = await api('/api/mill/products');
    millProductsCache = millList(products);
    const body = document.getElementById('millProductsBody');
    const sel = document.getElementById('millRestockProduct');
    if (body) {
        body.innerHTML = millProductsCache.map((p) => `
            <tr>
                <td>${escHtml((p.product_type || '').toUpperCase())}</td>
                <td>${p.pack_kg}kg</td>
                <td>${p.stock}</td>
                <td>${formatCurrency(p.unit_price || 0)}</td>
            </tr>
        `).join('') || '<tr><td colspan="4" class="text-muted text-center">Hakuna bidhaa</td></tr>';
    }
    if (sel) {
        sel.innerHTML = millProductsCache.map((p) =>
            `<option value="${p.id}">${escHtml(p.label || (p.product_type + ' ' + p.pack_kg + 'kg'))} (${p.stock})</option>`
        ).join('');
    }
}

function renderMillPosShelf() {
    const wrap = document.getElementById('millPosProducts');
    if (!wrap) return;
    wrap.innerHTML = millProductsCache.filter((p) => p.is_active !== false).map((p) => `
        <div class="col-6 col-md-4">
            <button type="button" class="btn btn-outline-primary w-100 text-start mb-1" onclick="addMillPosItem(${p.id})">
                <div class="fw-semibold">${escHtml(p.label || '')}</div>
                <div class="small">${formatCurrency(p.unit_price || 0)} · stoo ${p.stock}</div>
            </button>
        </div>
    `).join('') || '<p class="text-muted">Hakuna bidhaa ya unga</p>';
    renderMillPosCart();
}

function addMillPosItem(productId) {
    const p = millProductsCache.find((x) => String(x.id) === String(productId));
    if (!p) return;
    const line = millPosCart.find((x) => String(x.mill_product_id) === String(productId));
    if (line) {
        if (line.pack_count + 1 > (p.stock || 0)) {
            showToast('Stoo haitoshi', 'danger');
            return;
        }
        line.pack_count += 1;
    } else {
        if ((p.stock || 0) < 1) {
            showToast('Stoo haitoshi', 'danger');
            return;
        }
        millPosCart.push({
            mill_product_id: p.id,
            label: p.label,
            pack_count: 1,
            unit_price: Number(p.unit_price || 0),
        });
    }
    renderMillPosCart();
}

function changeMillPosQty(productId, delta) {
    const line = millPosCart.find((x) => String(x.mill_product_id) === String(productId));
    if (!line) return;
    line.pack_count += delta;
    if (line.pack_count <= 0) {
        millPosCart = millPosCart.filter((x) => String(x.mill_product_id) !== String(productId));
    }
    renderMillPosCart();
}

function renderMillPosCart() {
    const el = document.getElementById('millPosCart');
    const totalEl = document.getElementById('millPosTotal');
    if (!el) return;
    if (!millPosCart.length) {
        el.innerHTML = '<span class="text-muted">Hakuna bidhaa</span>';
        if (totalEl) totalEl.textContent = formatCurrency(0);
        return;
    }
    el.innerHTML = millPosCart.map((l) => `
        <div class="d-flex justify-content-between align-items-center border-bottom py-1">
            <div>${escHtml(l.label)} × ${l.pack_count}</div>
            <div class="btn-group btn-group-sm">
                <button type="button" class="btn btn-outline-secondary" onclick="changeMillPosQty(${l.mill_product_id}, -1)">−</button>
                <button type="button" class="btn btn-outline-secondary" onclick="changeMillPosQty(${l.mill_product_id}, 1)">+</button>
            </div>
        </div>
    `).join('');
    const total = millPosCart.reduce((s, l) => s + l.pack_count * l.unit_price, 0);
    if (totalEl) totalEl.textContent = formatCurrency(total);
}

async function submitMillPosCheckout() {
    if (!millPosCart.length) {
        showToast('Weka bidhaa kwenye kikapu', 'danger');
        return;
    }
    const paymentType = document.getElementById('millPosPayType')?.value || 'cash';
    const body = {
        payment_type: paymentType,
        mill_buyer_id: document.getElementById('millPosBuyer')?.value || null,
        buyer_name: document.getElementById('millPosBuyerName')?.value?.trim() || null,
        buyer_phone: document.getElementById('millPosBuyerPhone')?.value?.trim() || null,
        items: millPosCart.map((l) => ({
            mill_product_id: l.mill_product_id,
            pack_count: l.pack_count,
            unit_price: l.unit_price,
        })),
    };
    if (paymentType === 'credit') {
        body.credit_days = Number(document.getElementById('millSaleCreditDays')?.value || 7);
        if (!body.mill_buyer_id && !body.buyer_name) {
            showToast('Chagua au andika mnunuzi kwa deni', 'danger');
            return;
        }
    }
    if (!body.mill_buyer_id) delete body.mill_buyer_id;
    const result = await api('/api/mill/pack-sales', { method: 'POST', body: JSON.stringify(body) });
    if (result.success === false) {
        showToast(result.message || 'Hitilafu', 'danger');
        return;
    }
    showToast('Mauzo yamehifadhiwa');
    millPosCart = [];
    await loadMillStoo();
    await loadMillMauzo();
    await loadMillBuyers();
    await loadMillDebts();
    renderMillPosShelf();
}

async function loadMillMauzo() {
    const params = new URLSearchParams();
    const type = document.getElementById('millMauzoType')?.value;
    const kg = document.getElementById('millMauzoKg')?.value;
    const from = document.getElementById('millMauzoFrom')?.value;
    const to = document.getElementById('millMauzoTo')?.value;
    if (type) params.set('product_type', type);
    if (kg) params.set('pack_kg', kg);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const qs = params.toString() ? `?${params}` : '';
    const sales = await api('/api/mill/pack-sales' + qs);
    const salesBody = document.getElementById('millSalesBody');
    if (!salesBody) return;
    const saleRows = millList(sales);
    salesBody.innerHTML = saleRows.map((r) => `
        <tr>
            <td>${r.created_at ? formatDateTime(r.created_at) : '—'}</td>
            <td>${escHtml(r.buyer_name || '—')}</td>
            <td>${escHtml(r.product_type || '')}</td>
            <td>${r.pack_kg || ''}kg</td>
            <td>${r.pack_count || 0}</td>
            <td>${formatCurrency(r.total || 0)}</td>
            <td>${escHtml(r.payment_type || '')}${r.credit_days ? ` (${r.credit_days}d)` : ''}</td>
        </tr>
    `).join('') || '<tr><td colspan="7" class="text-muted text-center">Hakuna mauzo</td></tr>';
}

async function loadMillBuyers() {
    const res = await api('/api/mill/buyers');
    millBuyersCache = millList(res);
    const body = document.getElementById('millBuyersBody');
    const sel = document.getElementById('millPosBuyer');
    if (body) {
        body.innerHTML = millBuyersCache.map((b) => `
            <tr>
                <td>${escHtml(b.name || '')}</td>
                <td>${escHtml(b.phone || '—')}</td>
                <td>${formatCurrency(b.open_debt_balance || 0)}</td>
                <td>${escHtml(b.notes || '')}</td>
            </tr>
        `).join('') || '<tr><td colspan="4" class="text-muted text-center">Hakuna wateja wa mashineni</td></tr>';
    }
    if (sel) {
        const cur = sel.value;
        sel.innerHTML = '<option value="">— Mnunuzi (hiari / deni) —</option>' +
            millBuyersCache.map((b) => `<option value="${b.id}">${escHtml(b.name)}${b.phone ? ' · ' + escHtml(b.phone) : ''}</option>`).join('');
        if (cur) sel.value = cur;
    }
}

async function submitMillBuyer(e) {
    e.preventDefault();
    const body = {
        name: document.getElementById('millBuyerNameField').value.trim(),
        phone: document.getElementById('millBuyerPhoneField').value.trim() || null,
        notes: document.getElementById('millBuyerNotesField').value.trim() || null,
    };
    const result = await api('/api/mill/buyers', { method: 'POST', body: JSON.stringify(body) });
    if (result.success === false) {
        showToast(result.message || 'Hitilafu', 'danger');
        return false;
    }
    showToast('Mnunuzi ameongezwa');
    document.getElementById('millBuyerForm').reset();
    await loadMillBuyers();
    return false;
}

async function loadMillDebts() {
    const res = await api('/api/mill/debts?status=open');
    const body = document.getElementById('millDebtsBody');
    if (!body) return;
    const rows = millList(res);
    body.innerHTML = rows.map((d) => `
        <tr>
            <td>${escHtml(d.buyer?.name || '—')}</td>
            <td>${formatCurrency(d.amount || 0)}</td>
            <td class="text-danger">${formatCurrency(d.balance || 0)}</td>
            <td>${d.due_date ? formatDate(d.due_date) : '—'}</td>
            <td>${escHtml(d.status || '')}</td>
            <td><button class="btn btn-sm btn-success" onclick="openMillDebtPay(${d.id}, ${d.balance || 0})">Lipa</button></td>
        </tr>
    `).join('') || '<tr><td colspan="6" class="text-muted text-center">Hakuna deni</td></tr>';
}

function openMillDebtPay(id, balance) {
    document.getElementById('millDebtPayId').value = id;
    document.getElementById('millDebtPayAmount').value = balance || '';
    document.getElementById('millDebtPayReceipt').value = '';
    new bootstrap.Modal(document.getElementById('millDebtPayModal')).show();
}

async function submitMillDebtPay() {
    const id = document.getElementById('millDebtPayId').value;
    const amount = parseFloat(document.getElementById('millDebtPayAmount').value || '0');
    if (!id || !(amount > 0)) {
        showToast('Weka kiasi', 'danger');
        return;
    }
    const fd = new FormData();
    fd.append('amount', String(amount));
    fd.append('payment_method', document.getElementById('millDebtPayMethod').value || 'cash');
    const file = document.getElementById('millDebtPayReceipt')?.files?.[0];
    if (file) fd.append('receipt', file);
    const res = await fetch(`/api/mill/debts/${id}/pay`, { method: 'POST', body: fd, credentials: 'same-origin' });
    const json = await res.json();
    if (!res.ok || json.success === false) {
        showToast(json.message || 'Hitilafu', 'danger');
        return;
    }
    showToast('Malipo yamepokelewa');
    bootstrap.Modal.getInstance(document.getElementById('millDebtPayModal'))?.hide();
    await loadMillDebts();
    await loadMillBuyers();
}

async function submitMillIntake(e) {
    e.preventDefault();
    const paymentType = document.getElementById('millIntakePayType').value;
    const body = {
        agent_name: document.getElementById('millAgentName').value.trim(),
        maize_kg: Number(document.getElementById('millMaizeKg').value),
        unit_cost: Number(document.getElementById('millUnitCost').value || 0),
        payment_type: paymentType,
    };
    if (paymentType === 'credit') {
        body.credit_days = Number(document.getElementById('millIntakeCreditDays').value || 7);
    }
    const result = await api('/api/mill/intakes', { method: 'POST', body: JSON.stringify(body) });
    if (result.success === false) {
        showToast(result.message || 'Hitilafu', 'danger');
        return false;
    }
    showToast('Manunuzi yamehifadhiwa');
    document.getElementById('millIntakeForm').reset();
    toggleMillCreditDays('intake');
    await loadMillManunuzi();
    return false;
}

async function submitMillBatch(e) {
    e.preventDefault();
    const body = {
        maize_kg_used: Number(document.getElementById('millBatchMaize').value),
        sembe_kg: Number(document.getElementById('millBatchSembe').value || 0),
        dona_kg: Number(document.getElementById('millBatchDona').value || 0),
        sembe_pack_kg: Number(document.getElementById('millBatchSembePack')?.value || 25),
        dona_pack_kg: Number(document.getElementById('millBatchDonaPack')?.value || 25),
    };
    const result = await api('/api/mill/batches', { method: 'POST', body: JSON.stringify(body) });
    if (result.success === false) {
        showToast(result.message || 'Hitilafu', 'danger');
        return false;
    }
    showToast('Usagaji umerekodiwa — stoo imesasishwa');
    document.getElementById('millBatchForm').reset();
    await loadMillBatches();
    await loadMillStoo();
    renderMillPosShelf();
    return false;
}

async function submitMillRestock(e) {
    e.preventDefault();
    const body = {
        mill_product_id: Number(document.getElementById('millRestockProduct').value),
        quantity: Number(document.getElementById('millRestockQty').value),
        notes: document.getElementById('millRestockNotes').value.trim() || null,
    };
    const price = document.getElementById('millRestockPrice').value;
    if (price !== '') body.unit_price = Number(price);
    const result = await api('/api/mill/products/restock', { method: 'POST', body: JSON.stringify(body) });
    if (result.success === false) {
        showToast(result.message || 'Hitilafu', 'danger');
        return false;
    }
    showToast('Stoo imeongezwa');
    document.getElementById('millRestockForm').reset();
    await loadMillStoo();
    renderMillPosShelf();
    return false;
}

// =========================
// CUSTOMERS
// =========================
async function loadCustomers() {
    const result = await api('/api/customers');
    if (!result.success) return;
    
    customers = result.data;
    allCustomers = [...customers]; // Store original data for search
    
    renderCustomersTable();
}

function filterCustomersTable() {
    const searchInput = document.getElementById('customersSearchInput');
    if (!searchInput) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        customers = [...allCustomers];
    } else {
        customers = allCustomers.filter(c => {
            const searchText = `${c.name || ''} ${c.businessName || ''} ${c.phone || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
    }

    customersCurrentPage = 1;
    renderCustomersTable(1);
}

function renderCustomersTable(page = customersCurrentPage) {
    const tbody = document.getElementById('customersTableBody');
    if (!tbody) return;

    customersCurrentPage = page;
    const totalPages = Math.max(1, Math.ceil(customers.length / CUSTOMERS_PAGE_LIMIT));
    const start = (page - 1) * CUSTOMERS_PAGE_LIMIT;
    const pageItems = customers.slice(start, start + CUSTOMERS_PAGE_LIMIT);

    if (pageItems.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">Hakuna matokeo yaliyopatikana</td></tr>';
        renderPagination('customersPagination', 1, 1, renderCustomersTable);
        return;
    }

    tbody.innerHTML = pageItems.map(c => `
        <tr>
            <td>${c.name}</td>
            <td>${c.businessName || '-'}</td>
            <td>${c.type === 'wholesale' ? 'Jumla' : 'Rejareja'}</td>
            <td>${c.phone || '-'}</td>
            <td class="${c.totalDebt > 0 ? 'text-danger' : ''}">${formatCurrency(c.totalDebt || 0)}</td>
            <td>
                <button class="btn btn-sm btn-info btn-icon me-1" onclick="viewCustomerStatement('${c.id}')" title="Statement">
                    <i class="bi bi-file-text"></i>
                </button>
                <button class="btn btn-sm btn-primary btn-icon me-1" onclick="editCustomer('${c.id}')" title="Hariri">
                    <i class="bi bi-pencil"></i>
                </button>
                <button class="btn btn-sm btn-danger btn-icon" onclick="deleteCustomer('${c.id}')" title="Futa">
                    <i class="bi bi-trash"></i>
                </button>
            </td>
        </tr>
    `).join('');

    renderPagination('customersPagination', page, totalPages, renderCustomersTable);
}

async function saveCustomer() {
    const form = document.getElementById('customerForm');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    
    const customerId = document.getElementById('customerId').value;
    const url = customerId ? `/api/customers/${customerId}` : '/api/customers';
    const method = customerId ? 'PUT' : 'POST';
    
    const result = await api(url, { method, body: JSON.stringify(data) });
    
    if (result.success) {
        showToast(result.message);
        bootstrap.Modal.getInstance(document.getElementById('customerModal')).hide();
        form.reset();
        await loadCustomers();
    } else {
        showToast(result.message, 'danger');
    }
}

function showAddCustomerModal() {
    document.getElementById('customerId').value = '';
    document.getElementById('customerForm').reset();
    document.getElementById('customerModalLabel').textContent = 'Ongeza Mteja';
    new bootstrap.Modal(document.getElementById('customerModal')).show();
}

function editCustomer(id) {
    const customer = customers.find(c => c.id === id);
    if (!customer) return;
    
    document.getElementById('customerId').value = customer.id;
    document.getElementById('customerName').value = customer.name;
    document.getElementById('customerBusiness').value = customer.businessName || '';
    document.getElementById('customerType').value = customer.type;
    document.getElementById('customerPhone').value = customer.phone || '';
    document.getElementById('customerEmail').value = customer.email || '';
    document.getElementById('customerAddress').value = customer.address || '';
    document.getElementById('customerCreditLimit').value = customer.creditLimit || 0;
    
    document.getElementById('customerModalLabel').textContent = 'Hariri Mteja';
    new bootstrap.Modal(document.getElementById('customerModal')).show();
}

async function deleteCustomer(id) {
    if (!confirm('Una uhakika unataka kufuta mteja huyu?')) return;
    
    const result = await api(`/api/customers/${id}`, { method: 'DELETE' });
    if (result.success) {
        showToast(result.message);
        await loadCustomers();
    } else {
        showToast(result.message, 'danger');
    }
}

// =========================
// SALES
// =========================
function ensureSalesDateDefaults() {
    const startEl = document.getElementById('salesStartDate');
    const endEl = document.getElementById('salesEndDate');
    if (!startEl || !endEl) return;
    if (!startEl.value && !endEl.value) {
        const today = businessTodayYmd();
        startEl.value = today;
        endEl.value = today;
    }
}

function resetSalesFilters() {
    const today = businessTodayYmd();
    const startEl = document.getElementById('salesStartDate');
    const endEl = document.getElementById('salesEndDate');
    const searchEl = document.getElementById('salesSearchInput');
    if (startEl) startEl.value = today;
    if (endEl) endEl.value = today;
    if (searchEl) searchEl.value = '';
    loadSales(1);
}

function ensureExpensesDateDefaults() {
    const startEl = document.getElementById('expensesStartDate');
    const endEl = document.getElementById('expensesEndDate');
    if (!startEl || !endEl) return;
    if (!startEl.value && !endEl.value) {
        const today = businessTodayYmd();
        startEl.value = today;
        endEl.value = today;
    }
}

async function loadSales(page = 1) {
    salesCurrentPage = page;
    await syncServerTime();
    ensureSalesDateDefaults();
    const startDate = document.getElementById('salesStartDate')?.value;
    const endDate = document.getElementById('salesEndDate')?.value;
    
    const params = new URLSearchParams({ page, limit: PAGE_LIMIT });
    if (startDate) params.append('startDate', startDate);
    if (endDate) params.append('endDate', endDate);
    
    const result = await api('/api/sales?' + params.toString());
    if (!result.success) return;
    
    allSales = result.data || [];
    salesTotalPages = result.pages || 1;
    
    renderSalesTable();
    renderPagination('salesPagination', salesCurrentPage, salesTotalPages, loadSales);
}

function filterSalesTable() {
    const searchInput = document.getElementById('salesSearchInput');
    if (!searchInput || !allSales) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        renderSalesTableWithData(allSales);
    } else {
        const filtered = allSales.filter(s => {
            const searchText = `${s.receiptNumber || ''} ${s.customerName || ''} ${formatDateTime(s.createdAt) || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
        renderSalesTableWithData(filtered);
    }
}

function renderSalesTable() {
    renderSalesTableWithData(allSales);
}

function renderSalesTableWithData(sales) {
    const tbody = document.getElementById('salesTableBody');
    if (!tbody) return;
    
    if (!sales || sales.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted">Hakuna matokeo yaliyopatikana</td></tr>';
        return;
    }
    
    function getStatusBadge(status) {
        switch(status) {
            case 'pending_verification':
                return '<span class="badge bg-warning">Inasubiri</span>';
            case 'verified':
                return '<span class="badge bg-info">Imethibitishwa</span>';
            case 'completed':
                return '<span class="badge bg-success">Imekamilika</span>';
            default:
                return '<span class="badge bg-secondary">' + (status || 'N/A') + '</span>';
        }
    }
    
    const canPrint = currentUser && ['admin', 'owner', 'super_admin'].includes(currentUser.role);
    tbody.innerHTML = sales.map(s => `
        <tr>
            <td>${s.receiptNumber || 'N/A'}</td>
            <td>${formatDateTime(s.completedAt || s.verifiedAt || s.createdAt)}</td>
            <td>${s.customerName || 'Walk-in Customer'}</td>
            <td>${s.items ? s.items.length : 0}</td>
            <td>${formatCurrency(s.totalAmount || 0)}</td>
            <td>${s.paymentMethod ? s.paymentMethod.toUpperCase() : '-'}</td>
            <td>
                ${s.status ? getStatusBadge(s.status) : (
                    s.isCredit ? '<span class="badge bg-warning">Credit</span>' : '<span class="badge bg-success">Paid</span>'
                )}
            </td>
            <td class="text-nowrap">
                <button class="btn btn-sm btn-info btn-icon me-1" onclick="viewSale('${s.id}')" title="Ona">
                    <i class="bi bi-eye"></i>
                </button>
                ${canPrint ? `
                <button class="btn btn-sm btn-warning btn-icon" onclick="printSaleReceipt('${s.id}')" title="Chapisha risiti">
                    <i class="bi bi-printer"></i>
                </button>` : ''}
            </td>
        </tr>
    `).join('');
}

function printReceipt(saleId) {
    return printSaleReceipt(saleId, { previewOnly: true });
}

/** Open receipt from Mauzo — preview only (no office auto-print queue). */
async function printSaleReceipt(saleId, { previewOnly = true } = {}) {
    const role = currentUser && currentUser.role;
    if (!['admin', 'owner', 'super_admin'].includes(role)) {
        showToast('Receipt printing is for admin.', 'info');
        return;
    }
    const url = `/api/sales/${saleId}/receipt`;
    const popup = window.open(url, `receipt-sale-${saleId}`, 'width=420,height=720');
    if (!popup) {
        showToast('Ruhusu pop-ups ili kuona risiti', 'warning');
    }
}

// =========================
// CREDITS
// =========================
async function loadCredits() {
    const [creditsResult, settingsResult] = await Promise.all([
        api('/api/credit-sales'),
        api('/api/settings')
    ]);
    
    if (!creditsResult.success) {
        showToast(creditsResult.message || 'Imeshindikana kupakia madeni', 'danger');
        return;
    }
    const credits = creditsResult.data || [];
    
    const tbody = document.getElementById('creditsTableBody');
    if (!tbody) return;
    
    const loanLimitDays = (settingsResult.success && settingsResult.data?.loanLimitAlertDays) ?? 7;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const overdue = credits.filter(c => c.status !== 'paid' && c.dueDate && new Date(c.dueDate) < today);
    const nearDue = credits.filter(c => {
        if (c.status === 'paid' || !c.dueDate) return false;
        const due = new Date(c.dueDate);
        due.setHours(0, 0, 0, 0);
        const diffDays = Math.ceil((due - today) / (1000 * 60 * 60 * 24));
        return diffDays >= 0 && diffDays <= loanLimitDays;
    });
    
    const alertEl = document.getElementById('creditsLoanAlert');
    const alertText = document.getElementById('creditsLoanAlertText');
    if (alertEl && alertText) {
        if (overdue.length > 0) {
            alertEl.className = 'alert alert-danger d-flex align-items-center mb-3';
            alertEl.classList.remove('d-none');
            alertText.textContent = `ONYO: Kuna ${overdue.length} mkopo ${overdue.length === 1 ? 'umefika' : 'wamefika'} tarehe ya malipo! Tafadhali wasiliana na wateja.`;
        } else if (nearDue.length > 0) {
            alertEl.className = 'alert alert-warning d-flex align-items-center mb-3';
            alertEl.classList.remove('d-none');
            alertText.textContent = `ONYO: Kuna ${nearDue.length} mkopo ${nearDue.length === 1 ? 'unakaribia' : 'wanakaribia'} tarehe ya malipo (ndani ya siku ${loanLimitDays}).`;
        } else {
            alertEl.classList.add('d-none');
        }
    }
    
    tbody.innerHTML = credits.map(c => {
        const isOverdue = c.status !== 'paid' && c.dueDate && new Date(c.dueDate) < today;
        const isNearDue = !isOverdue && c.status !== 'paid' && c.dueDate && (() => {
            const due = new Date(c.dueDate);
            due.setHours(0, 0, 0, 0);
            const diffDays = Math.ceil((due - today) / (1000 * 60 * 60 * 24));
            return diffDays >= 0 && diffDays <= loanLimitDays;
        })();
        const dueDateClass = isOverdue ? 'text-danger fw-bold' : isNearDue ? 'text-warning' : '';
        return `
        <tr class="${isOverdue ? 'table-danger' : isNearDue ? 'table-warning' : ''}">
            <td>${c.receiptNumber}</td>
            <td>${c.customerName}</td>
            <td>${formatCurrency(c.totalAmount)}</td>
            <td>${formatCurrency(c.paidAmount)}</td>
            <td class="text-danger">${formatCurrency(c.balance)}</td>
            <td class="${dueDateClass}">${formatDate(c.dueDate)}${isOverdue ? ' <span class="badge bg-danger">Umechelewa</span>' : isNearDue ? ' <span class="badge bg-warning text-dark">Karibu</span>' : ''}</td>
            <td>
                <span class="badge ${c.status === 'paid' ? 'bg-success' : 'bg-warning'}">
                    ${c.status === 'paid' ? 'Paid' : 'Pending'}
                </span>
            </td>
            <td>
                <button class="btn btn-sm btn-outline-secondary btn-icon" onclick="openDebtReceipts('${c.id}')" title="Risiti">
                    <i class="bi bi-receipt"></i>
                </button>
                ${c.status !== 'paid' ? `
                    <button class="btn btn-sm btn-success btn-icon" onclick="showPaymentModal('${c.id}')" title="Lipa">
                        <i class="bi bi-cash"></i>
                    </button>
                ` : ''}
            </td>
        </tr>
    `}).join('') || '<tr><td colspan="8" class="text-center text-muted">Hakuna madeni</td></tr>';
}

function showPaymentModal(creditId) {
    document.getElementById('paymentCreditId').value = creditId;
    document.getElementById('paymentAmount').value = '';
    document.getElementById('paymentMethod').value = 'cash';
    document.getElementById('paymentReference').value = '';
    const noteEl = document.getElementById('paymentNote');
    if (noteEl) noteEl.value = '';
    const receiptEl = document.getElementById('paymentReceipt');
    if (receiptEl) receiptEl.value = '';
    new bootstrap.Modal(document.getElementById('paymentModal')).show();
}

async function showAddDebtModal() {
    const select = document.getElementById('manualDebtCustomerId');
    const nameEl = document.getElementById('manualDebtCustomerName');
    const phoneEl = document.getElementById('manualDebtCustomerPhone');
    const amountEl = document.getElementById('manualDebtAmount');
    const noteEl = document.getElementById('manualDebtNote');
    const daysEl = document.getElementById('manualDebtCreditDays');
    if (nameEl) nameEl.value = '';
    if (phoneEl) phoneEl.value = '';
    if (amountEl) amountEl.value = '';
    if (noteEl) noteEl.value = 'Marekebisho — malipo hayajakamilika';
    if (daysEl) daysEl.value = '7';
    if (select) {
        select.innerHTML = '<option value="">— Chagua mteja au andika jina chini —</option>';
        const result = await api('/api/customers');
        const list = (result.success && (result.data || [])) || [];
        list.forEach((c) => {
            const opt = document.createElement('option');
            opt.value = String(c.id);
            opt.textContent = `${c.name || 'Mteja'}${c.phone ? ` (${c.phone})` : ''}`;
            opt.dataset.name = c.name || '';
            opt.dataset.phone = c.phone || '';
            select.appendChild(opt);
        });
    }
    new bootstrap.Modal(document.getElementById('addDebtModal')).show();
}

function onManualDebtCustomerPicked() {
    const select = document.getElementById('manualDebtCustomerId');
    if (!select || !select.value) return;
    const opt = select.options[select.selectedIndex];
    const nameEl = document.getElementById('manualDebtCustomerName');
    const phoneEl = document.getElementById('manualDebtCustomerPhone');
    if (nameEl) nameEl.value = opt.dataset.name || opt.textContent || '';
    if (phoneEl) phoneEl.value = opt.dataset.phone || '';
}

async function saveManualDebt() {
    const customerId = document.getElementById('manualDebtCustomerId')?.value || '';
    const customerName = document.getElementById('manualDebtCustomerName')?.value?.trim() || '';
    const customerPhone = document.getElementById('manualDebtCustomerPhone')?.value?.trim() || '';
    const amount = parseFloat(document.getElementById('manualDebtAmount')?.value || '0');
    const creditDays = Number(document.getElementById('manualDebtCreditDays')?.value || 7);
    const note = document.getElementById('manualDebtNote')?.value?.trim() || '';

    if (!(amount > 0)) {
        showToast('Weka kiasi sahihi cha deni', 'danger');
        return;
    }
    if (!customerId && !customerName) {
        showToast('Chagua au andika jina la mteja', 'danger');
        return;
    }
    if (creditDays !== 7 && creditDays !== 10) {
        showToast('Chagua siku 7 au 10', 'danger');
        return;
    }

    const body = {
        amount,
        credit_days: creditDays,
        note: note || 'Marekebisho ya deni',
    };
    if (customerId) body.customer_id = customerId;
    if (customerName) body.customer_name = customerName;
    if (customerPhone) body.customer_phone = customerPhone;

    const result = await api('/api/credit-sales', {
        method: 'POST',
        body: JSON.stringify(body),
    });

    if (result.success) {
        showToast(result.message || 'Deni limeongezwa');
        bootstrap.Modal.getInstance(document.getElementById('addDebtModal'))?.hide();
        await loadCredits();
    } else {
        showToast(result.message || 'Imeshindikana kuhifadhi deni', 'danger');
    }
}

async function savePayment() {
    const creditId = document.getElementById('paymentCreditId').value;
    const amount = parseFloat(document.getElementById('paymentAmount').value || '0');
    if (!creditId || !(amount > 0)) {
        showToast('Weka kiasi sahihi', 'danger');
        return;
    }

    const fd = new FormData();
    fd.append('amount', String(amount));
    fd.append('payment_method', document.getElementById('paymentMethod').value || 'cash');
    const reference = document.getElementById('paymentReference').value.trim();
    if (reference) fd.append('reference', reference);
    const note = document.getElementById('paymentNote')?.value?.trim();
    if (note) fd.append('note', note);
    const file = document.getElementById('paymentReceipt')?.files?.[0];
    if (file) fd.append('receipt', file);

    const result = await api(`/api/credit-sales/${creditId}/pay`, {
        method: 'POST',
        body: fd,
    });

    if (result.success) {
        showToast(result.message || 'Malipo yamepokelewa');
        bootstrap.Modal.getInstance(document.getElementById('paymentModal')).hide();
        await loadCredits();
    } else {
        showToast(result.message, 'danger');
    }
}

let currentDebtPaymentsCache = [];

async function openDebtReceipts(debtId) {
    const body = document.getElementById('debtReceiptsBody');
    if (!body) return;
    body.innerHTML = '<p class="text-muted">Inapakia...</p>';
    new bootstrap.Modal(document.getElementById('debtReceiptsModal')).show();

    const result = await api(`/api/credit-sales/${debtId}/payments`);
    if (!result.success) {
        body.innerHTML = `<p class="text-danger">${escapeHtml(result.message || 'Imeshindikana')}</p>`;
        return;
    }
    const payments = result.data || [];
    currentDebtPaymentsCache = payments;
    if (!payments.length) {
        body.innerHTML = '<p class="text-muted mb-0">Bado hakuna malipo yaliyorekodiwa</p>';
        return;
    }

    body.innerHTML = payments.map((pay) => {
        const receipt = pay.receiptUrl || pay.receipt_url;
        const isPdf = receipt && String(receipt).toLowerCase().includes('.pdf');
        const media = receipt
            ? (isPdf
                ? `<a href="${escapeHtml(receipt)}" target="_blank" class="btn btn-sm btn-outline-secondary mt-2"><i class="bi bi-file-earmark-pdf"></i> Fungua PDF</a>`
                : `<div class="mt-2"><a href="${escapeHtml(receipt)}" target="_blank"><img src="${escapeHtml(receipt)}" alt="Risiti" style="max-width:100%;max-height:220px;border:1px solid #ddd;border-radius:4px;"></a></div>`)
            : '<div class="small text-muted mt-1">Hakuna faili la risiti</div>';
        const paidAt = pay.paidAt || pay.paid_at || pay.createdAt;
        return `
            <div class="border rounded p-3 mb-3">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <div>
                        <div class="fw-semibold">${formatCurrency(pay.amount)}</div>
                        <div class="small text-muted">${formatDateTime(paidAt)} · ${escapeHtml(pay.paymentMethod || pay.payment_method || '—')}</div>
                        ${pay.reference ? `<div class="small">Ref: ${escapeHtml(pay.reference)}</div>` : ''}
                        ${pay.note || pay.notes ? `<div class="small mt-1">${escapeHtml(pay.note || pay.notes)}</div>` : ''}
                    </div>
                    <button class="btn btn-sm btn-outline-primary" onclick="openEditDebtPayment('${debtId}', '${pay.id}')" title="Hariri">
                        <i class="bi bi-pencil"></i>
                    </button>
                </div>
                ${media}
            </div>
        `;
    }).join('');
}

function openEditDebtPayment(debtId, paymentId) {
    const payment = currentDebtPaymentsCache.find((p) => String(p.id) === String(paymentId));
    if (!payment) {
        showToast('Malipo hayapatikani', 'danger');
        return;
    }
    document.getElementById('editDebtId').value = debtId;
    document.getElementById('editDebtPaymentId').value = payment.id;
    document.getElementById('editDebtAmount').value = payment.amount ?? '';
    document.getElementById('editDebtMethod').value = payment.paymentMethod || payment.payment_method || 'cash';
    document.getElementById('editDebtReference').value = payment.reference || '';
    document.getElementById('editDebtNote').value = payment.note || payment.notes || '';
    const paidAt = payment.paidAt || payment.paid_at;
    document.getElementById('editDebtPaidAt').value = paidAt
        ? String(paidAt).slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    document.getElementById('editDebtReceipt').value = '';
    new bootstrap.Modal(document.getElementById('editDebtPaymentModal')).show();
}

async function submitEditDebtPayment() {
    const debtId = document.getElementById('editDebtId').value;
    const paymentId = document.getElementById('editDebtPaymentId').value;
    const amount = parseFloat(document.getElementById('editDebtAmount').value || '0');
    if (!debtId || !paymentId || !(amount > 0)) {
        showToast('Weka kiasi sahihi', 'danger');
        return;
    }

    const fd = new FormData();
    fd.append('amount', String(amount));
    fd.append('payment_method', document.getElementById('editDebtMethod').value || 'cash');
    const reference = document.getElementById('editDebtReference').value.trim();
    if (reference) fd.append('reference', reference);
    const note = document.getElementById('editDebtNote').value.trim();
    if (note) fd.append('note', note);
    const paidAt = document.getElementById('editDebtPaidAt').value;
    if (paidAt) fd.append('paid_at', paidAt);
    const file = document.getElementById('editDebtReceipt').files?.[0];
    if (file) fd.append('receipt', file);

    const result = await api(`/api/credit-sales/${debtId}/payments/${paymentId}`, {
        method: 'PUT',
        body: fd,
    });

    if (result.success) {
        showToast(result.message || 'Malipo yamehaririwa');
        bootstrap.Modal.getInstance(document.getElementById('editDebtPaymentModal'))?.hide();
        await openDebtReceipts(debtId);
        await loadCredits();
    } else {
        showToast(result.message, 'danger');
    }
}

// =========================
// EXPENSES
// =========================
async function loadExpenses() {
    await syncServerTime();
    ensureExpensesDateDefaults();
    const startDate = document.getElementById('expensesStartDate')?.value;
    const endDate = document.getElementById('expensesEndDate')?.value;
    
    let url = '/api/expenses';
    const params = new URLSearchParams();
    if (startDate) params.append('startDate', startDate);
    if (endDate) params.append('endDate', endDate);
    if (params.toString()) {
        url += '?' + params.toString();
    }
    
    const result = await api(url);
    if (!result.success) return;
    
    const expenses = result.data || [];
    allExpenses = [...expenses]; // Store original data for search
    
    renderExpensesTable();
}

function filterExpensesTable() {
    const searchInput = document.getElementById('expensesSearchInput');
    if (!searchInput || !allExpenses) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        renderExpensesTableWithData(allExpenses);
    } else {
        const filtered = allExpenses.filter(e => {
            const categoryLabels = {
                rent: 'kodi',
                utilities: 'umeme maji',
                salaries: 'mishahara',
                transport: 'usafiri',
                supplies: 'vifaa',
                other: 'mengine'
            };
            const searchText = `${categoryLabels[e.category] || e.category || ''} ${e.description || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
        renderExpensesTableWithData(filtered);
    }
}

function renderExpensesTable() {
    renderExpensesTableWithData(allExpenses);
}

function renderExpensesTableWithData(expenses) {
    const tbody = document.getElementById('expensesTableBody');
    if (!tbody) return;
    
    if (!expenses || expenses.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">Hakuna matokeo yaliyopatikana</td></tr>';
        return;
    }
    
    const categoryLabels = {
        rent: 'Kodi',
        utilities: 'Umeme/Maji',
        salaries: 'Mishahara',
        transport: 'Usafiri',
        supplies: 'Vifaa',
        other: 'Mengine'
    };
    
    tbody.innerHTML = expenses.map(e => `
        <tr>
            <td>${formatDate(e.date)}</td>
            <td>${categoryLabels[e.category] || e.category}</td>
            <td>${e.description}</td>
            <td>${formatCurrency(e.amount)}</td>
            <td>${e.paymentMethod?.toUpperCase() || 'CASH'}</td>
            <td>
                <button class="btn btn-sm btn-primary btn-icon me-1" onclick="editExpense('${e.id}')" title="Hariri">
                    <i class="bi bi-pencil"></i>
                </button>
                <button class="btn btn-sm btn-danger btn-icon" onclick="deleteExpense('${e.id}')" title="Futa">
                    <i class="bi bi-trash"></i>
                </button>
            </td>
        </tr>
    `).join('');
}

async function saveExpense() {
    const form = document.getElementById('expenseForm');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    
    const expenseId = document.getElementById('expenseId').value;
    const url = expenseId ? `/api/expenses/${expenseId}` : '/api/expenses';
    const method = expenseId ? 'PUT' : 'POST';
    
    const result = await api(url, { method, body: JSON.stringify(data) });
    
    if (result.success) {
        showToast(result.message);
        bootstrap.Modal.getInstance(document.getElementById('expenseModal')).hide();
        form.reset();
        await loadExpenses();
    } else {
        showToast(result.message, 'danger');
    }
}

function showAddExpenseModal() {
    document.getElementById('expenseId').value = '';
    document.getElementById('expenseForm').reset();
    document.getElementById('expenseDate').value = new Date().toISOString().split('T')[0];
    document.getElementById('expenseModalLabel').textContent = 'Ongeza Matumizi';
    new bootstrap.Modal(document.getElementById('expenseModal')).show();
}

function editExpense(id) {
    if (!allExpenses || allExpenses.length === 0) {
        // If expenses aren't loaded, load them first
        loadExpenses().then(() => editExpense(id));
        return;
    }
    
    const expense = allExpenses.find(e => e.id === id);
    if (!expense) {
        showToast('Matumizi hayapatikani', 'danger');
        return;
    }
    
    document.getElementById('expenseId').value = expense.id;
    document.getElementById('expenseCategory').value = expense.category || 'other';
    document.getElementById('expenseDescription').value = expense.description || '';
    document.getElementById('expenseAmount').value = expense.amount || '';
    document.getElementById('expenseDate').value = expense.date ? expense.date.split('T')[0] : new Date().toISOString().split('T')[0];
    document.getElementById('expensePaymentMethod').value = expense.paymentMethod || 'cash';
    
    document.getElementById('expenseModalLabel').textContent = 'Hariri Matumizi';
    new bootstrap.Modal(document.getElementById('expenseModal')).show();
}

async function deleteExpense(id) {
    if (!confirm('Una uhakika unataka kufuta matumizi haya?')) return;
    
    const result = await api(`/api/expenses/${id}`, { method: 'DELETE' });
    if (result.success) {
        showToast(result.message);
        await loadExpenses();
    } else {
        showToast(result.message, 'danger');
    }
}

// =========================
// USERS
// =========================
async function loadUsers() {
    const result = await api('/api/users');
    if (!result || result.success === false) {
        showToast(result?.message || 'Imeshindikana kupakia watumiaji', 'danger');
        allUsers = [];
        renderUsersTable();
        return;
    }

    let users = result.data;
    if (users && !Array.isArray(users) && Array.isArray(users.data)) {
        users = users.data;
    }
    if (!Array.isArray(users)) users = [];

    // Shop admin does not manage mashineni supervisor / super_admin accounts
    if (currentUser && currentUser.role !== 'super_admin') {
        users = users.filter((u) => !['supervisor', 'super_admin'].includes(u.role));
    }
    allUsers = users.slice();
    renderUsersTable();
}

function filterUsersTable() {
    const searchInput = document.getElementById('usersSearchInput');
    if (!searchInput || !allUsers) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        renderUsersTableWithData(allUsers);
    } else {
        const filtered = allUsers.filter(u => {
            const searchText = `${u.username || ''} ${u.fullName || ''} ${u.email || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
        renderUsersTableWithData(filtered);
    }
}

function renderUsersTable() {
    renderUsersTableWithData(allUsers);
}

function renderUsersTableWithData(users) {
    const tbody = document.getElementById('usersTableBody');
    if (!tbody) return;
    
    if (!users || users.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted">Hakuna matokeo yaliyopatikana</td></tr>';
        return;
    }
    
    const roleLabels = {
        admin: 'Admin',
        supervisor: 'Msimamizi',
        super_admin: 'Super Admin',
        cashier: 'Karani',
        cashier_2: 'Karani 2',
        storekeeper: 'Mhifadhi Stoo',
        reception: 'Reception',
        store_viewer: 'Mwangaliaji Stoo'
    };
    
    tbody.innerHTML = users.map(u => `
        <tr>
            <td>${u.username}</td>
            <td>${u.fullName}</td>
            <td>${u.email || '-'}</td>
            <td>${u.phone || '-'}</td>
            <td><span class="badge bg-primary">${roleLabels[u.role] || u.role}</span></td>
            <td>
                <span class="status-dot ${u.status === 'active' ? 'active' : 'inactive'}"></span>
                ${u.status === 'active' ? 'Active' : 'Inactive'}
            </td>
            <td>${u.lastLogin ? formatDateTime(u.lastLogin) : 'Hajaingia'}</td>
            <td>
                <button class="btn btn-sm btn-primary btn-icon me-1" onclick="editUser('${u.id}')" title="Hariri">
                    <i class="bi bi-pencil"></i>
                </button>
                ${u.username !== 'admin' ? `
                    <button class="btn btn-sm btn-danger btn-icon" onclick="deleteUser('${u.id}')" title="Futa">
                        <i class="bi bi-trash"></i>
                    </button>
                ` : ''}
            </td>
        </tr>
    `).join('');
}

async function saveUser() {
    const form = document.getElementById('userForm');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    
    // Remove empty password
    if (!data.password) delete data.password;
    
    const userId = document.getElementById('userId').value;
    const url = userId ? `/api/users/${userId}` : '/api/users';
    const method = userId ? 'PUT' : 'POST';
    
    const result = await api(url, { method, body: JSON.stringify(data) });
    
    if (result.success) {
        showToast(result.message || 'Mtumiaji amehifadhiwa');
        bootstrap.Modal.getInstance(document.getElementById('userModal')).hide();
        form.reset();
        await loadUsers();
    } else {
        const detail = result.errors && Object.values(result.errors).flat()[0];
        showToast(detail || result.message || 'Imeshindikana kuhifadhi mtumiaji', 'danger');
    }
}

function showAddUserModal() {
    document.getElementById('userId').value = '';
    document.getElementById('userForm').reset();
    document.getElementById('userPassword').required = true;
    document.getElementById('userModalLabel').textContent = 'Ongeza Mtumiaji';
    // Remove any temporarily-added hidden role options from a previous edit
    document.querySelectorAll('#userRole option[data-hidden="true"]').forEach(o => o.remove());
    syncUserRoleOptionsForActor();
    loadBranchOptions('userBranch');
    new bootstrap.Modal(document.getElementById('userModal')).show();
}

async function editUser(id) {
    const result = await api('/api/users');
    if (!result.success) return;
    
    const user = (result.data || []).find((u) => String(u.id) === String(id));
    if (!user) {
        showToast('Mtumiaji hapatikani', 'danger');
        return;
    }
    
    document.getElementById('userId').value = user.id;
    document.getElementById('userUsername').value = user.username;
    document.getElementById('userFullName').value = user.fullName;
    document.getElementById('userEmail').value = user.email || '';
    document.getElementById('userPhone').value = user.phone || '';
    syncUserRoleOptionsForActor();
    document.getElementById('userRole').value = user.role;
    // If user has a hidden role (reception/store_viewer), temporarily add it so it shows correctly
    const roleSelect = document.getElementById('userRole');
    if (!roleSelect.querySelector(`option[value="${user.role}"]`)) {
        const labels = { reception: 'Reception', store_viewer: 'Mwangaliaji Stoo (Store Viewer)' };
        const opt = document.createElement('option');
        opt.value = user.role;
        opt.textContent = labels[user.role] || user.role;
        opt.dataset.hidden = 'true';
        roleSelect.appendChild(opt);
    }
    // Admin cannot edit supervisor / super_admin accounts
    if (currentUser && currentUser.role !== 'super_admin' && ['supervisor', 'super_admin'].includes(user.role)) {
        showToast('Akaunti hii inaweza kuhaririwa na super admin pekee', 'warning');
        return;
    }
    roleSelect.value = user.role;
    document.getElementById('userStatus').value = user.status;
    document.getElementById('userPassword').value = '';
    document.getElementById('userPassword').required = false;
    document.getElementById('userPassword').placeholder = 'Acha tupu kuweka nenosiri la sasa';

    await loadBranches();
    loadBranchOptions('userBranch');
    document.getElementById('userBranch').value = user.branchId || '';
    
    document.getElementById('userModalLabel').textContent = 'Hariri Mtumiaji';
    new bootstrap.Modal(document.getElementById('userModal')).show();
}

async function deleteUser(id) {
    if (!confirm('Una uhakika unataka kufuta mtumiaji huyu?')) return;
    
    // Show password confirmation modal
    pendingDeleteAction = {
        type: 'user',
        id: id,
        callback: async (password) => {
            const result = await api(`/api/users/${id}`, { 
                method: 'DELETE',
                body: JSON.stringify({ adminPassword: password })
            });
            if (result.success) {
                showToast(result.message);
                await loadUsers();
            } else {
                showToast(result.message, 'danger');
            }
        }
    };
    
    document.getElementById('passwordConfirmInput').value = '';
    new bootstrap.Modal(document.getElementById('passwordConfirmModal')).show();
}

// =========================
// BRANCHES
// =========================
async function loadBranches() {
    const result = await api('/api/branches');
    if (result.success) {
        branches = result.data;
    }
}

async function loadBranchesList() {
    await loadBranches();
    
    const tbody = document.getElementById('branchesTableBody');
    if (!tbody) return;
    
    tbody.innerHTML = branches.map(b => `
        <tr>
            <td>${b.name}</td>
            <td>${b.address || '-'}</td>
            <td>${b.phone || '-'}</td>
            <td>${b.email || '-'}</td>
            <td>
                <span class="status-dot ${b.status === 'active' ? 'active' : 'inactive'}"></span>
                ${b.status === 'active' ? 'Active' : 'Inactive'}
            </td>
            <td>
                <button class="btn btn-sm btn-primary btn-icon me-1" onclick="editBranch('${b.id}')" title="Hariri">
                    <i class="bi bi-pencil"></i>
                </button>
            </td>
        </tr>
    `).join('') || '<tr><td colspan="6" class="text-center text-muted">Hakuna matawi</td></tr>';
}

function loadBranchOptions(selectId) {
    const select = document.getElementById(selectId);
    if (!select) return;
    
    select.innerHTML = '<option value="">Chagua Tawi</option>' + 
        branches.filter(b => b.status === 'active').map(b => 
            `<option value="${b.id}">${b.name}</option>`
        ).join('');
}

async function saveBranch() {
    const form = document.getElementById('branchForm');
    const formData = new FormData(form);
    const data = Object.fromEntries(formData.entries());
    
    const branchId = document.getElementById('branchId').value;
    const url = branchId ? `/api/branches/${branchId}` : '/api/branches';
    const method = branchId ? 'PUT' : 'POST';
    
    const result = await api(url, { method, body: JSON.stringify(data) });
    
    if (result.success) {
        showToast(result.message);
        bootstrap.Modal.getInstance(document.getElementById('branchModal')).hide();
        form.reset();
        await loadBranchesList();
    } else {
        showToast(result.message, 'danger');
    }
}

function showAddBranchModal() {
    document.getElementById('branchId').value = '';
    document.getElementById('branchForm').reset();
    document.getElementById('branchModalLabel').textContent = 'Ongeza Tawi';
    new bootstrap.Modal(document.getElementById('branchModal')).show();
}

function editBranch(id) {
    const branch = branches.find(b => b.id === id);
    if (!branch) return;
    document.getElementById('branchId').value = branch.id;
    document.getElementById('branchName').value = branch.name || '';
    document.getElementById('branchAddress').value = branch.address || '';
    document.getElementById('branchPhone').value = branch.phone || '';
    document.getElementById('branchEmail').value = branch.email || '';
    document.getElementById('branchModalLabel').textContent = 'Hariri Tawi';
    new bootstrap.Modal(document.getElementById('branchModal')).show();
}

// =========================
// REPORTS
// =========================
const REPORT_PERIOD_LABEL = {
    day: 'Leo',
    week: 'Wiki hii',
    month: 'Mwezi huu',
    months: 'Miezi',
    year: 'Mwaka',
};
const REPORT_MONTH_COUNTS = [1, 3, 6, 12];
const REPORT_MIN_YEAR = 2024;

let reportPeriod = 'week';
let reportMonthCount = 3;
let reportYear = Math.max(new Date().getFullYear(), 2026);
let reportDetail = 'sales';
let reportRequest = 0;
let reportPurchaseRequest = 0;
let reportCache = null;

function reportIso(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function reportAddDays(date, days) {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
}

function reportEachDay(start, end, visit) {
    for (let cursor = new Date(start); cursor <= end; cursor = reportAddDays(cursor, 1)) {
        visit(cursor);
    }
}

function reportRange(period) {
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    const start = new Date(end);
    if (period === 'week') start.setDate(start.getDate() - 6);
    else if (period === 'month') start.setDate(1);
    else if (period === 'months') {
        const count = REPORT_MONTH_COUNTS.includes(reportMonthCount) ? reportMonthCount : 3;
        start.setDate(1);
        start.setMonth(start.getMonth() - (count - 1));
    } else if (period === 'year') {
        const year = reportYearChoices().includes(reportYear) ? reportYear : reportYearChoices()[0];
        start.setFullYear(year, 0, 1);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (year < today.getFullYear()) end.setFullYear(year, 11, 31);
    }
    return { start, end, startDate: reportIso(start), endDate: reportIso(end) };
}

function reportYearChoices() {
    const newest = Math.max(new Date().getFullYear(), 2026);
    const years = [];
    for (let year = newest; year >= REPORT_MIN_YEAR; year -= 1) years.push(year);
    return years;
}

function reportIntro(period) {
    if (period === 'months') {
        return reportMonthCount === 1 ? 'Katika mwezi 1' : `Katika miezi ${reportMonthCount}`;
    }
    if (period === 'year') return `Mwaka ${reportYear}`;
    return REPORT_PERIOD_LABEL[period] || 'Kipindi hiki';
}

function syncReportPeriodUi() {
    document.querySelectorAll('#reportPeriods [data-period]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.period === reportPeriod);
    });
    const monthsEl = document.getElementById('reportMonthCounts');
    const yearsEl = document.getElementById('reportYearChoices');
    if (monthsEl) monthsEl.hidden = reportPeriod !== 'months';
    if (yearsEl) {
        yearsEl.hidden = reportPeriod !== 'year';
        yearsEl.innerHTML = `<span class="report-sub-label">Chagua mwaka</span>${reportYearChoices().map((year) => (
            `<button type="button" data-year="${year}" class="${year === reportYear ? 'active' : ''}" onclick="setReportYear(${year})">${year}</button>`
        )).join('')}`;
    }
    document.querySelectorAll('#reportMonthCounts [data-months]').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.months) === reportMonthCount);
    });
    const monthsBtn = document.getElementById('reportMonthsBtn');
    if (monthsBtn) monthsBtn.textContent = reportPeriod === 'months' ? `Miezi ${reportMonthCount}` : 'Miezi';
    const yearBtn = document.getElementById('reportYearBtn');
    if (yearBtn) yearBtn.textContent = reportPeriod === 'year' ? `Mwaka ${reportYear}` : 'Mwaka';
}

function reportPayLabel(method) {
    const labels = {
        cash: 'Cash',
        bank: 'Bank',
        mpesa: 'M-Pesa',
        airtel: 'Airtel Money',
        tigo: 'Tigo Pesa',
        halopesa: 'Halo Pesa',
        credit: 'Mkopo',
        card: 'Kadi',
    };
    const key = String(method || 'other').toLowerCase().trim();
    if (labels[key]) return labels[key];
    if (!key || key === 'other') return 'Nyingine';
    if (key.includes('mobile') || key.includes('pesa')) return 'Pesa ya simu';
    return key.charAt(0).toUpperCase() + key.slice(1);
}

function setReportPeriod(period) {
    if (!REPORT_PERIOD_LABEL[period]) return;
    reportPeriod = period;
    syncReportPeriodUi();
    loadReports();
}

function setReportMonthCount(count) {
    const next = Number(count);
    if (!REPORT_MONTH_COUNTS.includes(next)) return;
    reportMonthCount = next;
    reportPeriod = 'months';
    syncReportPeriodUi();
    loadReports();
}

function setReportYear(year) {
    const next = Number(year);
    if (!reportYearChoices().includes(next)) return;
    reportYear = next;
    reportPeriod = 'year';
    syncReportPeriodUi();
    loadReports();
}

function showReportDetail(which) {
    reportDetail = which === 'purchases' ? 'purchases' : 'sales';
    const salesPane = document.getElementById('salesReport');
    const purchasePane = document.getElementById('purchaseReport');
    if (salesPane) salesPane.style.display = reportDetail === 'sales' ? '' : 'none';
    if (purchasePane) purchasePane.style.display = reportDetail === 'purchases' ? '' : 'none';
    document.getElementById('salesReportTab')?.classList.toggle('active', reportDetail === 'sales');
    document.getElementById('purchaseReportTab')?.classList.toggle('active', reportDetail === 'purchases');
    if (reportDetail === 'purchases') loadPurchaseReport();
    else renderSalesDetail();
}

async function loadReports() {
    const ticket = ++reportRequest;
    const range = reportRange(reportPeriod);
    const storyEl = document.getElementById('reportStory');
    if (storyEl) storyEl.textContent = 'Inapakia mtiririko wa pesa…';

    const salesUrl = `/api/reports/sales?groupBy=day&startDate=${range.startDate}&endDate=${range.endDate}`;
    const cashUrl = `/api/cashflow/summary?from=${range.startDate}&to=${range.endDate}`;
    const [salesRes, cashRes] = await Promise.all([api(salesUrl), api(cashUrl)]);
    if (ticket !== reportRequest) return;

    if (!salesRes.success) {
        showToast(salesRes.message || 'Hitilafu katika kupata ripoti ya mauzo', 'danger');
    }

    reportCache = {
        key: `${range.startDate}|${range.endDate}`,
        range,
        sales: salesRes.success ? (salesRes.data || {}) : { summary: {}, groupedData: [], sales: [] },
        cashflow: cashRes.success ? (cashRes.data || {}) : null,
        purchases: null,
    };

    renderReportOverview();
    if (reportDetail === 'purchases') await loadPurchaseReport();
    else renderSalesDetail();
}

async function loadSalesReport() {
    showReportDetail('sales');
}

function bucketReportSeries(grouped, period, start, end) {
    const byDate = Object.create(null);
    (grouped || []).forEach((row) => {
        if (row && row.date) byDate[String(row.date).slice(0, 10)] = row;
    });
    const take = (day) => {
        const row = byDate[reportIso(day)] || {};
        return {
            cash: Number(row.cash) || 0,
            debts: Number(row.debts) || 0,
        };
    };

    if (period === 'day' || period === 'week') {
        const buckets = [];
        reportEachDay(start, end, (day) => {
            const value = take(day);
            const label = period === 'day'
                ? day.toLocaleDateString('sw-TZ', { weekday: 'long', day: 'numeric', month: 'short' })
                : day.toLocaleDateString('sw-TZ', { weekday: 'short', day: 'numeric' });
            buckets.push({ label, ...value });
        });
        return buckets;
    }

    if (period === 'month') {
        const buckets = [];
        let cursor = new Date(start);
        while (cursor <= end) {
            const weekStart = new Date(cursor);
            let weekEnd = reportAddDays(weekStart, 6);
            if (weekEnd > end) weekEnd = new Date(end);
            let cash = 0;
            let debts = 0;
            reportEachDay(weekStart, weekEnd, (day) => {
                const value = take(day);
                cash += value.cash;
                debts += value.debts;
            });
            const month = weekStart.toLocaleDateString('sw-TZ', { month: 'short' });
            buckets.push({
                label: `${weekStart.getDate()}–${weekEnd.getDate()} ${month}`,
                cash,
                debts,
            });
            cursor = reportAddDays(weekEnd, 1);
        }
        return buckets;
    }

    const buckets = [];
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const last = new Date(end.getFullYear(), end.getMonth(), 1);
    while (cursor <= last) {
        const year = cursor.getFullYear();
        const monthIndex = cursor.getMonth();
        let cash = 0;
        let debts = 0;
        (grouped || []).forEach((row) => {
            const parts = String(row.date || '').slice(0, 10).split('-');
            if (Number(parts[0]) === year && Number(parts[1]) === monthIndex + 1) {
                cash += Number(row.cash) || 0;
                debts += Number(row.debts) || 0;
            }
        });
        buckets.push({
            label: cursor.toLocaleDateString('sw-TZ', { month: 'short', year: '2-digit' }),
            cash,
            debts,
        });
        cursor.setMonth(cursor.getMonth() + 1);
    }
    return buckets;
}

function renderDuoChart(buckets) {
    if (!buckets.length) {
        return '<p class="text-muted text-center py-3 mb-0">Hakuna siku za kuonyesha.</p>';
    }
    const max = Math.max(...buckets.flatMap((bucket) => [bucket.cash, bucket.debts]), 1);
    const cols = buckets.map((bucket) => {
        const cashH = bucket.cash > 0 ? Math.max(4, Math.round((bucket.cash / max) * 100)) : 0;
        const debtH = bucket.debts > 0 ? Math.max(4, Math.round((bucket.debts / max) * 100)) : 0;
        return `
            <div class="report-duo-col">
                <div class="report-duo-value">${escapeHtml(formatCurrencyShort(bucket.cash))}</div>
                <div class="report-duo-bars">
                    <div class="report-duo-bar in" style="height:${cashH}%" title="Taslimu ${escapeHtml(formatCurrency(bucket.cash))}"></div>
                    <div class="report-duo-bar credit" style="height:${debtH}%" title="Mkopo ${escapeHtml(formatCurrency(bucket.debts))}"></div>
                </div>
                <div class="report-duo-label">${escapeHtml(bucket.label)}</div>
            </div>`;
    }).join('');
    return `
        <div class="report-duo-chart">${cols}</div>
        <div class="report-legend">
            <span><i class="report-swatch in"></i>Taslimu iliyokusanywa</span>
            <span><i class="report-swatch credit"></i>Mauzo ya mkopo (bado haijalipwa)</span>
        </div>
        <p class="report-chart-note">Bluu ni pesa iliyolipwa. Njano ni mauzo yaliyoandikwa kama deni, si pesa iliyotoka.</p>`;
}

function renderWhereChart(rows) {
    const max = Math.max(...rows.map((row) => Number(row.value) || 0), 1);
    const body = rows.map((row) => {
        const amount = row.value == null ? null : Number(row.value) || 0;
        const width = amount > 0 ? Math.max(2, Math.round((amount / max) * 100)) : 0;
        const shown = amount == null ? '—' : formatCurrency(amount);
        return `
            <div class="hbar-row">
                <div class="hbar-label-row">
                    <span>${escapeHtml(row.label)}</span>
                    <span style="font-weight:700;">${escapeHtml(shown)}</span>
                </div>
                <div class="hbar-track">
                    <div class="hbar-fill ${row.cls}" style="width:${width}%;"></div>
                </div>
                <div class="report-chart-note" style="margin-top:2px;">${escapeHtml(row.hint)}</div>
            </div>`;
    }).join('');
    return `
        <div class="hbar-chart">${body}</div>
        <p class="report-chart-note">Kila mstari ni kiasi chake. Si sehemu za jumla moja.</p>`;
}

function renderReportOverview() {
    if (!reportCache) return;
    const summary = reportCache.sales.summary || {};
    const cashflow = reportCache.cashflow;
    const mapato = cashflow ? Number(cashflow.mapato) || 0 : null;
    const matumizi = cashflow ? Number(cashflow.matumizi) || 0 : null;
    const net = cashflow ? Number(cashflow.net) || 0 : null;
    const breakdown = (cashflow && cashflow.matumizi_breakdown) || {};
    const purchaseOut = Number(breakdown.purchase_payments) || 0;
    const expenses = Number(breakdown.expenses) || 0;
    const totalCash = summary.totalCash != null ? Number(summary.totalCash) || 0 : Number(summary.totalRevenue) || 0;
    const totalDebts = Number(summary.totalDebts) || 0;
    const intro = reportIntro(reportPeriod);

    const storyEl = document.getElementById('reportStory');
    if (storyEl) {
        if (!cashflow) {
            storyEl.textContent = `${intro} hatukuweza kupata pesa iliyoingia na iliyotoka. Chati ya mauzo bado iko chini.`;
        } else if (net >= 0) {
            storyEl.innerHTML = `${escapeHtml(intro)} duka lilipokea <strong>${escapeHtml(formatCurrency(mapato))}</strong>, likatumia <strong>${escapeHtml(formatCurrency(matumizi))}</strong> (manunuzi na matumizi), na kubaki na <strong>${escapeHtml(formatCurrency(net))}</strong>.`;
        } else {
            storyEl.innerHTML = `${escapeHtml(intro)} duka lilipokea <strong>${escapeHtml(formatCurrency(mapato))}</strong>, likatumia <strong>${escapeHtml(formatCurrency(matumizi))}</strong> (manunuzi na matumizi), na matumizi yamezidi mapato kwa <strong>${escapeHtml(formatCurrency(Math.abs(net)))}</strong>.`;
        }
    }

    const inEl = document.getElementById('reportIn');
    const outEl = document.getElementById('reportOut');
    const netEl = document.getElementById('reportNet');
    const outNote = document.getElementById('reportOutNote');
    const netNote = document.getElementById('reportNetNote');
    if (inEl) inEl.textContent = mapato == null ? '—' : formatCurrency(mapato);
    if (outEl) {
        outEl.textContent = matumizi == null ? '—' : formatCurrency(matumizi);
        outEl.classList.add('is-out');
    }
    if (outNote && cashflow) {
        outNote.textContent = `Manunuzi ${formatCurrency(purchaseOut)} · Matumizi ${formatCurrency(expenses)}`;
    }
    if (netEl) {
        netEl.textContent = net == null ? '—' : formatCurrency(net);
        netEl.classList.toggle('is-positive', net != null && net >= 0);
        netEl.classList.toggle('is-negative', net != null && net < 0);
    }
    if (netNote) {
        netNote.textContent = net == null
            ? 'Kilichobaki baada ya kulipa manunuzi na matumizi.'
            : (net >= 0
                ? 'Kilichobaki baada ya kulipa manunuzi na matumizi.'
                : 'Matumizi yamezidi pesa iliyoingia.');
    }

    const flowChart = document.getElementById('reportFlowChart');
    if (flowChart) {
        const buckets = bucketReportSeries(
            reportCache.sales.groupedData || [],
            reportPeriod,
            reportCache.range.start,
            reportCache.range.end,
        );
        flowChart.innerHTML = renderDuoChart(buckets);
    }

    const whereChart = document.getElementById('reportWhereChart');
    if (whereChart) {
        whereChart.innerHTML = renderWhereChart([
            {
                label: 'Taslimu iliyokusanywa',
                hint: 'Mauzo yaliyolipwa taslimu, kadi, au pesa ya simu.',
                value: totalCash,
                cls: 'hbar-blue',
            },
            {
                label: 'Mauzo ya mkopo',
                hint: 'Thamani iliyoandikwa kama deni. Bado haijaingia kama pesa.',
                value: totalDebts,
                cls: 'hbar-yellow',
            },
            {
                label: 'Malipo ya wasambazaji',
                hint: cashflow ? 'Pesa iliyotoka kwenda manunuzi.' : 'Hakuna data ya pesa iliyotoka.',
                value: cashflow ? purchaseOut : null,
                cls: 'hbar-green',
            },
            {
                label: 'Matumizi',
                hint: cashflow ? 'Gharama za duka katika kipindi hiki.' : 'Hakuna data ya matumizi.',
                value: cashflow ? expenses : null,
                cls: 'hbar-rose',
            },
        ]);
    }
}

function renderSalesDetail() {
    const container = document.getElementById('salesReport');
    if (!container || !reportCache || reportDetail !== 'sales') return;
    const summary = reportCache.sales.summary || {};
    const sales = [...(reportCache.sales.sales || [])].sort(
        (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0),
    );
    const revenue = Number(summary.totalRevenue) || 0;
    const count = Number(summary.totalTransactions) || sales.length;
    const avg = Number(summary.averageTransaction) || (count > 0 ? revenue / count : 0);

    const mix = {};
    sales.forEach((sale) => {
        const key = sale.paymentMethod || sale.payment_method || 'other';
        mix[key] = (mix[key] || 0) + (Number(sale.totalAmount ?? sale.total) || 0);
    });
    const mixRows = Object.entries(mix)
        .map(([method, total]) => ({ method, total }))
        .sort((a, b) => b.total - a.total);
    const mixMax = Math.max(...mixRows.map((row) => row.total), 1);
    const mixHtml = mixRows.length
        ? `<div class="hbar-chart">${mixRows.map((row) => {
            const width = Math.max(2, Math.round((row.total / mixMax) * 100));
            return `
                <div class="hbar-row">
                    <div class="hbar-label-row">
                        <span>${escapeHtml(reportPayLabel(row.method))}</span>
                        <span style="font-weight:700;">${escapeHtml(formatCurrency(row.total))}</span>
                    </div>
                    <div class="hbar-track">
                        <div class="hbar-fill hbar-blue" style="width:${width}%;"></div>
                    </div>
                </div>`;
        }).join('')}</div>`
        : '<p class="text-muted mb-0">Hakuna mauzo katika kipindi hiki.</p>';

    const shown = sales.slice(0, 12);
    const rows = shown.map((sale) => {
        const receipt = sale.receiptNumber || sale.serial_number || sale.id || '—';
        const customer = sale.customerName || 'Walk-in';
        const amount = Number(sale.totalAmount ?? sale.total) || 0;
        return `
            <tr>
                <td>${escapeHtml(sale.createdAt ? formatDateTime(sale.createdAt) : '—')}</td>
                <td>${escapeHtml(receipt)}</td>
                <td>${escapeHtml(customer)}</td>
                <td>${escapeHtml(reportPayLabel(sale.paymentMethod || sale.payment_method))}</td>
                <td>${escapeHtml(formatCurrency(amount))}</td>
            </tr>`;
    }).join('') || '<tr><td colspan="5" class="text-center text-muted">Hakuna mauzo katika kipindi hiki.</td></tr>';

    const more = sales.length > shown.length
        ? `<p class="report-chart-note mb-0">Inaonyesha ${shown.length} ya mauzo ${sales.length}.</p>`
        : '';

    container.innerHTML = `
        <p class="report-story" style="margin-bottom:14px;">
            Mauzo <strong>${count}</strong>, jumla ya thamani <strong>${escapeHtml(formatCurrency(revenue))}</strong>.
            Wastani <strong>${escapeHtml(formatCurrency(avg))}</strong> kwa muamala.
        </p>
        <h6 class="mb-2">Njia za malipo</h6>
        ${mixHtml}
        <h6 class="mt-4 mb-2">Mauzo ya hivi karibuni</h6>
        <div class="table-responsive">
            <table class="table table-sm mb-2">
                <thead>
                    <tr>
                        <th>Tarehe</th>
                        <th>Risiti</th>
                        <th>Mteja</th>
                        <th>Malipo</th>
                        <th>Kiasi</th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>
        </div>
        ${more}`;
}

async function loadCashflowBalance(startDate, endDate) {
    const params = new URLSearchParams();
    if (startDate) params.set('from', startDate);
    if (endDate) params.set('to', endDate);
    const qs = params.toString() ? `?${params}` : '';
    return api(`/api/cashflow/summary${qs}`);
}

function summarizePurchases(list) {
    const purchases = Array.isArray(list) ? list : [];
    const totalPurchases = purchases.reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);
    const cashPurchases = purchases
        .filter((p) => p.paymentType === 'cash')
        .reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);
    const creditPurchases = purchases
        .filter((p) => p.paymentType !== 'cash')
        .reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);
    const totalPaidForCredits = purchases.reduce((sum, p) => sum + (Number(p.totalPaid) || 0), 0);
    const totalRemainingDebt = purchases.reduce((sum, p) => sum + (Number(p.remainingBalance) || 0), 0);
    const totalItems = purchases.reduce((sum, p) => (
        sum + (p.items || []).reduce((itemSum, item) => itemSum + (Number(item.quantity) || 0), 0)
    ), 0);
    return {
        purchases,
        summary: {
            totalPurchases,
            totalOrders: purchases.length,
            averageOrder: purchases.length ? totalPurchases / purchases.length : 0,
            cashPurchases,
            creditPurchases,
            totalPaidForCredits,
            totalRemainingDebt,
            totalSuppliers: new Set(purchases.map((p) => p.supplierId).filter(Boolean)).size,
            totalItems,
        },
    };
}

async function loadPurchaseReport() {
    const container = document.getElementById('purchaseReport');
    if (!container || reportDetail !== 'purchases') return;
    if (!reportCache) {
        await loadReports();
        return;
    }
    if (reportCache.purchases) {
        renderPurchaseDetail(reportCache.purchases);
        return;
    }

    const ticket = ++reportPurchaseRequest;
    container.innerHTML = '<p class="text-muted mb-0">Inapakia manunuzi…</p>';
    const { startDate, endDate } = reportCache.range;
    const result = await api(`/api/purchases?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`);
    if (ticket !== reportPurchaseRequest) return;
    if (!reportCache || reportCache.range.startDate !== startDate) return;

    if (!result.success) {
        showToast(result.message || 'Hitilafu katika kupata ripoti ya manunuzi', 'danger');
        container.innerHTML = '<p class="text-muted mb-0">Hatukuweza kupata manunuzi.</p>';
        return;
    }

    reportCache.purchases = summarizePurchases(result.data);
    window.currentPurchaseReportData = reportCache.purchases;
    renderPurchaseDetail(reportCache.purchases);
}

function renderPurchaseDetail(data) {
    const container = document.getElementById('purchaseReport');
    if (!container) return;
    const summary = data.summary;
    const creditLeft = summary.totalRemainingDebt || 0;
    const rows = data.purchases.map((p) => {
        const paid = Number(p.totalPaid) || 0;
        const balance = p.paymentType === 'credit' ? (Number(p.remainingBalance) || 0) : 0;
        const id = JSON.stringify(String(p.id));
        return `
            <tr>
                <td>${escapeHtml(p.createdAt ? formatDate(p.createdAt) : '—')}</td>
                <td>${escapeHtml(p.invoiceNumber || p.reference || '—')}</td>
                <td>${escapeHtml(p.supplierName || '—')}</td>
                <td>${escapeHtml(formatCurrency(p.totalAmount || 0))}</td>
                <td><span class="badge bg-${p.paymentType === 'credit' ? 'warning' : 'success'}">${p.paymentType === 'credit' ? 'Mkopo' : 'Cash'}</span></td>
                <td>${escapeHtml(formatCurrency(paid))}</td>
                <td>${p.paymentType === 'credit' ? `<span class="text-danger fw-bold">${escapeHtml(formatCurrency(balance))}</span>` : '—'}</td>
                <td>
                    <button class="btn btn-sm btn-info btn-icon" onclick='viewPurchaseDetails(${id})' title="Angalia Maelezo">
                        <i class="bi bi-eye"></i>
                    </button>
                </td>
            </tr>`;
    }).join('') || '<tr><td colspan="8" class="text-center text-muted">Hakuna manunuzi katika kipindi hiki.</td></tr>';

    container.innerHTML = `
        <div class="d-flex justify-content-between align-items-start gap-3 mb-3">
            <p class="report-story mb-0">
                Manunuzi <strong>${summary.totalOrders}</strong> yenye jumla <strong>${escapeHtml(formatCurrency(summary.totalPurchases))}</strong>.
                Yamelipwa <strong>${escapeHtml(formatCurrency(summary.totalPaidForCredits))}</strong>,
                deni la wasambazaji baki <strong>${escapeHtml(formatCurrency(creditLeft))}</strong>.
            </p>
            <button class="btn btn-sm btn-success flex-shrink-0" onclick="exportPurchaseReportToExcel()">
                <i class="bi bi-file-earmark-excel me-1"></i>Export Excel
            </button>
        </div>
        <div class="table-responsive">
            <table class="table table-sm mb-0">
                <thead>
                    <tr>
                        <th>Tarehe</th>
                        <th>Invoice</th>
                        <th>Msambazaji</th>
                        <th>Kiasi</th>
                        <th>Aina</th>
                        <th>Kilicholipwa</th>
                        <th>Deni baki</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>${rows}</tbody>
            </table>
        </div>`;
    window.currentPurchaseReportData = data;
}

function exportPurchaseReportToExcel() {
    const data = window.currentPurchaseReportData;
    if (!data || !data.summary || !data.purchases) {
        showToast('Hakuna data ya ku-export', 'danger');
        return;
    }
    const range = reportCache && reportCache.range;
    const startDate = range ? range.startDate : '';
    const endDate = range ? range.endDate : '';
    const summary = data.summary;

    let csv = '\uFEFF';
    csv += 'RIPOTI YA MANUNUZI\n';
    csv += `Tarehe: ${startDate && endDate ? `${startDate} - ${endDate}` : 'Zote'}\n`;
    csv += `Tarehe ya Kuunda: ${formatDateTime(new Date())}\n\n`;
    csv += 'MUHTASARI\n';
    csv += `Jumla ya Manunuzi,${summary.totalPurchases}\n`;
    csv += `Idadi ya Manunuzi,${summary.totalOrders}\n`;
    csv += `Wastani wa Manunuzi,${Math.round(summary.averageOrder)}\n`;
    csv += `Manunuzi ya Cash,${summary.cashPurchases}\n`;
    csv += `Manunuzi ya Mkopo,${summary.creditPurchases}\n`;
    csv += `Kiasi Kilicholipwa,${summary.totalPaidForCredits || 0}\n`;
    csv += `Deni Baki,${summary.totalRemainingDebt || 0}\n`;
    csv += `Msambazaji,${summary.totalSuppliers}\n`;
    csv += `Bidhaa Zinazonunuliwa,${summary.totalItems}\n\n`;
    csv += 'ORODHA YA MANUNUZI\n';
    csv += 'Tarehe,Invoice,Msambazaji,Kiasi,Aina ya Malipo,Kiasi Kilicholipwa,Deni Baki\n';

    data.purchases.forEach((p) => {
        const date = p.createdAt ? formatDate(p.createdAt) : '';
        const invoice = String(p.invoiceNumber || p.reference || '').replace(/"/g, '""');
        const supplier = String(p.supplierName || '').replace(/"/g, '""');
        const amount = Number(p.totalAmount) || 0;
        const paymentType = p.paymentType === 'credit' ? 'Mkopo' : 'Cash';
        const paid = Number(p.totalPaid) || 0;
        const balance = p.paymentType === 'credit' ? (Number(p.remainingBalance) || 0) : 0;
        csv += `"${date}","${invoice}","${supplier}",${amount},"${paymentType}",${paid},${balance}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `Ripoti_Manunuzi_${startDate || 'zote'}_${endDate || 'zote'}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Ripoti ime-download kama faili ya Excel', 'success');
}

async function loadProfitLossReport() {
    showReportDetail('sales');
}


// =========================
// ACTIVITY LOGS
// =========================
async function loadActivityLogs() {
    const result = await api('/api/activity-logs');
    if (!result.success) return;
    
    const tbody = document.getElementById('logsTableBody');
    if (!tbody) return;

    const allowed = ['LOGIN', 'LOGOUT', 'LOGIN_FAILED'];
    const filtered = result.data.filter(l =>
        allowed.includes(l.action) || l.action.startsWith('DELETE')
    );
    
    tbody.innerHTML = filtered.slice(0, 200).map(l => {
        const badgeClass = l.action === 'LOGOUT' ? 'bg-secondary'
            : l.action === 'LOGIN_FAILED' ? 'bg-danger'
            : l.action.startsWith('DELETE') ? 'bg-warning text-dark'
            : 'bg-success';
        return `
        <tr>
            <td>${formatDateTime(l.timestamp)}</td>
            <td>${l.userName}</td>
            <td><span class="badge ${badgeClass}">${l.action}</span></td>
            <td>${l.details}</td>
            <td><code>${l.ipAddress}</code></td>
        </tr>`;
    }).join('') || '<tr><td colspan="5" class="text-center text-muted">Hakuna logs</td></tr>';
}

// =========================
// SETTINGS
// =========================
async function loadSettings() {
    const result = await api('/api/settings');
    if (!result.success) return;
    
    const settings = result.data;
    
    document.getElementById('settingCompanyName').value = settings.companyName || '';
    document.getElementById('settingCompanyAddress').value = settings.companyAddress || '';
    document.getElementById('settingCompanyPhone').value = settings.companyPhone || '';
    document.getElementById('settingCompanyEmail').value = settings.companyEmail || '';
    document.getElementById('settingCurrency').value = settings.currency || 'TZS';
    document.getElementById('settingLowStock').value = settings.lowStockThreshold || 10;
    document.getElementById('settingExpiryDays').value = settings.expiryAlertDays || 30;
    document.getElementById('settingLoanLimitDays').value = settings.loanLimitAlertDays ?? 7;
    document.getElementById('settingTaxRate').value = settings.taxRate || 18;
    document.getElementById('settingReceiptFooter').value = settings.receiptFooter || '';
    const paperEl = document.getElementById('settingReceiptPaper');
    if (paperEl) paperEl.value = String(settings.receiptPaperMm) === '80' ? '80' : '58';
}

async function saveSettings() {
    const data = {
        companyName: document.getElementById('settingCompanyName').value,
        companyAddress: document.getElementById('settingCompanyAddress').value,
        companyPhone: document.getElementById('settingCompanyPhone').value,
        companyEmail: document.getElementById('settingCompanyEmail').value,
        currency: document.getElementById('settingCurrency').value,
        lowStockThreshold: parseInt(document.getElementById('settingLowStock').value),
        expiryAlertDays: parseInt(document.getElementById('settingExpiryDays').value),
        loanLimitAlertDays: parseInt(document.getElementById('settingLoanLimitDays').value) || 7,
        taxRate: parseFloat(document.getElementById('settingTaxRate').value),
        receiptFooter: document.getElementById('settingReceiptFooter').value,
        receiptPaperMm: Number(document.getElementById('settingReceiptPaper')?.value) === 80 ? 80 : 58,
    };
    
    const result = await api('/api/settings', { 
        method: 'PUT', 
        body: JSON.stringify(data) 
    });
    
    if (result.success) {
        showToast(result.message);
    } else {
        showToast(result.message, 'danger');
    }
}

async function createBackup() {
    const result = await api('/api/backup', { method: 'POST' });
    if (result.success) {
        showToast(result.message);
    } else {
        showToast(result.message, 'danger');
    }
}

// =========================
// NOTIFICATIONS
// =========================
async function loadNotifications() {
    try {
        const result = await api('/api/notifications');
        if (!result.success) return;
        
        const notifications = result.data || [];
        const unreadCount = notifications.filter(n => !n.read).length;
        
        // Update badge
        const badge = document.getElementById('notificationBadge');
        if (badge) {
            badge.textContent = unreadCount;
            badge.style.display = unreadCount > 0 ? 'flex' : 'none';
        }
        
        // Update list
        const list = document.getElementById('notificationList');
        if (list) {
            list.innerHTML = notifications.slice(0, 20).map(n => `
                <div class="notification-item ${n.read ? '' : 'unread'}" onclick="markNotificationRead('${n.id}')">
                    <div class="title">
                        <i class="bi bi-${n.type === 'low_stock' ? 'exclamation-triangle text-warning' : 'clock text-danger'} me-2"></i>
                        ${n.title}
                    </div>
                    <div class="message">${n.message}</div>
                    <div class="time">${formatDateTime(n.createdAt)}</div>
                </div>
            `).join('') || '<div class="text-center text-muted p-4">Hakuna arifa</div>';
        }
    } catch (error) {
        console.log('Failed to load notifications:', error);
    }
}

async function markNotificationRead(id) {
    await api(`/api/notifications/${id}/read`, { method: 'PUT' });
    await loadNotifications();
}

// =========================
// HELPER FUNCTIONS
// =========================
async function loadProductOptions(selectId) {
    const select = document.getElementById(selectId);
    if (!select) {
        console.error('Product select element not found:', selectId);
        return;
    }
    
    // Ensure products are loaded before populating dropdown
    if (!products || products.length === 0) {
        await loadProducts();
    }
    
    // Filter active products
    const activeProducts = products.filter(p => p.status === 'active');
    
    // Populate dropdown
    if (activeProducts.length === 0) {
        select.innerHTML = '<option value="">Hakuna bidhaa (Ongeza bidhaa kwanza)</option>';
    } else {
        select.innerHTML = '<option value="">Chagua Bidhaa</option>' + 
            activeProducts.map(p => 
                `<option value="${p.id}">${p.name} (${p.currentStock || 0} ${p.unit || 'pcs'})</option>`
            ).join('');
    }
}

// =========================
// POS SYSTEM
// =========================
function sameId(a, b) {
    return a != null && b != null && String(a) === String(b);
}

function addToCart(productId) {
    const product = products.find(p => sameId(p.id, productId));
    if (!product) return;

    const id = String(product.id);
    const existingItem = cart.find(item => sameId(item.productId, id));

    if (existingItem) {
        if (existingItem.quantity >= product.currentStock) {
            showToast('Stock haitoshi', 'danger');
            return;
        }
        existingItem.quantity++;
    } else {
        cart.push({
            productId: id,
            name: product.name,
            price: product.retailPrice,
            wholesalePrice: product.wholesalePrice,
            quantity: 1,
            maxStock: product.currentStock
        });
    }

    renderCart();
}

function updateCartItemQty(productId, change) {
    const item = cart.find(i => sameId(i.productId, productId));
    if (!item) return;

    const newQty = item.quantity + change;

    if (newQty <= 0) {
        removeFromCart(productId);
        return;
    }

    if (newQty > item.maxStock) {
        showToast('Stock haitoshi', 'danger');
        return;
    }

    item.quantity = newQty;
    renderCart();
}

function setCartItemQty(productId, newQty) {
    const item = cart.find(i => sameId(i.productId, productId));
    if (!item) return;

    // Parse and validate input
    const qty = parseInt(newQty);

    if (isNaN(qty) || qty <= 0) {
        // If invalid, restore original quantity
        renderCart();
        return;
    }

    if (qty > item.maxStock) {
        showToast('Stock haitoshi. Kiwango cha juu ni ' + item.maxStock, 'danger');
        renderCart(); // Restore original quantity
        return;
    }

    item.quantity = qty;
    renderCart();
}

function removeFromCart(productId) {
    cart = cart.filter(item => !sameId(item.productId, productId));
    renderCart();
}

function clearCart() {
    if (cart.length > 0 && confirm('Futa vitu vyote?')) {
        cart = [];
        renderCart();
    }
}

function renderCart() {
    const cartItems = document.getElementById('cartItems');
    const cartTotal = document.getElementById('cartTotal');
    const cartCount = document.getElementById('cartCount');
    
    const saleType = document.getElementById('posSaleType')?.value || 'retail';
    
    if (cartItems) {
        cartItems.innerHTML = cart.map(item => {
            const price = saleType === 'wholesale' ? item.wholesalePrice : item.price;
            const total = price * item.quantity;
            return `
                <div class="cart-item">
                    <div>
                        <div class="fw-bold">${item.name}</div>
                        <div class="small text-muted">${formatCurrency(price)} x ${item.quantity}</div>
                    </div>
                    <div class="d-flex align-items-center gap-2">
                        <div class="qty-control">
                            <button onclick="updateCartItemQty('${item.productId}', -1)">-</button>
                            <input type="number" 
                                   min="1" 
                                   max="${item.maxStock}" 
                                   value="${item.quantity}" 
                                   onchange="setCartItemQty('${item.productId}', this.value)"
                                   onblur="setCartItemQty('${item.productId}', this.value)"
                                   onkeypress="if(event.key === 'Enter') { setCartItemQty('${item.productId}', this.value); this.blur(); }">
                            <button onclick="updateCartItemQty('${item.productId}', 1)">+</button>
                        </div>
                        <span class="fw-bold">${formatCurrency(total)}</span>
                        <button class="btn btn-sm btn-danger btn-icon" onclick="removeFromCart('${item.productId}')">
                            <i class="bi bi-x"></i>
                        </button>
                    </div>
                </div>
            `;
        }).join('') || '<p class="text-muted text-center p-4">Hakuna bidhaa kwenye kikapu</p>';
    }
    
    // Calculate total
    const subtotal = cart.reduce((sum, item) => {
        const price = saleType === 'wholesale' ? item.wholesalePrice : item.price;
        return sum + (price * item.quantity);
    }, 0);
    
    const discount = parseFloat(document.getElementById('posDiscount')?.value) || 0;
    const total = subtotal - discount;
    
    if (cartTotal) {
        cartTotal.textContent = formatCurrency(total);
    }
    
    if (cartCount) {
        cartCount.textContent = cart.reduce((sum, item) => sum + item.quantity, 0);
    }
}

function togglePosCreditDays() {
    const wrap = document.getElementById('posCreditDaysContainer');
    const checked = document.getElementById('posIsCredit')?.checked;
    if (wrap) wrap.style.display = checked ? '' : 'none';
}

async function completeSale() {
    if (cart.length === 0) {
        showToast('Hakuna bidhaa kwenye kikapu', 'danger');
        return;
    }
    
    const saleType = document.getElementById('posSaleType').value;
    const customerId = document.getElementById('posCustomer').value;
    const paymentMethod = document.getElementById('posPaymentMethod').value;
    const discount = parseFloat(document.getElementById('posDiscount').value) || 0;
    const isCredit = document.getElementById('posIsCredit').checked;
    const creditRequest = document.getElementById('posCreditRequest')?.checked || false;
    const creditDaysEl = document.querySelector('input[name="posCreditDays"]:checked');
    const creditDays = creditDaysEl ? Number(creditDaysEl.value) : 7;
    
    // Reception role: check if credit request needs customer
    if (currentUser && currentUser.role === 'reception' && creditRequest && !customerId) {
        showToast('Chagua mteja kwa ombi la mkopo', 'danger');
        return;
    }
    
    // Admin/Cashier: check if credit sale needs customer
    if (isCredit && !customerId && (!currentUser || currentUser.role !== 'reception')) {
        showToast('Chagua mteja kwa mauzo ya mkopo', 'danger');
        return;
    }
    
    const items = cart.map(item => {
        const product = products.find(p => String(p.id) === String(item.productId))
            || allProducts.find(p => String(p.id) === String(item.productId));
        const price = saleType === 'wholesale'
            ? (product?.wholesalePrice ?? item.price)
            : (product?.retailPrice ?? product?.price ?? item.price);
        return {
        productId: item.productId,
            quantity: item.quantity,
            price,
            saleType,
        };
    });
    
    const data = {
        items,
        customerId: customerId || null,
        saleType,
        paymentMethod,
        discount,
        isCredit: (currentUser && currentUser.role === 'reception') ? false : isCredit, // Reception can't create credit sales directly
        creditRequest: (currentUser && currentUser.role === 'reception') ? creditRequest : false // Reception can request credit
    };
    if (data.isCredit) data.credit_days = creditDays;
    
    const result = await api('/api/sales', { 
        method: 'POST', 
        body: JSON.stringify(data) 
    });
    
    if (result.success) {
        showToast(result.message);
        cart = [];
        document.getElementById('posDiscount').value = '';
        document.getElementById('posCustomer').value = '';
        document.getElementById('posCustomerSearch').value = '';
        document.getElementById('posIsCredit').checked = false;
        togglePosCreditDays();
        if (document.getElementById('posCreditRequest')) {
            document.getElementById('posCreditRequest').checked = false;
        }
        renderCart();
        await loadProducts(); // Refresh stock
        renderPOSProducts();
        
        if (result.data.status === 'completed') {
            showToast('Sale saved. Receipt is waiting for admin.', 'info');
        } else if (result.data.status === 'pending_verification') {
            showToast('Agizo limewasilishwa. Cashier atathibitisha na kukamilisha malipo.', 'info');
        }
    } else {
        showToast(result.message, 'danger');
    }
}

// =========================
// PURCHASES
// =========================
let purchaseItems = [];

async function loadPurchases(page = 1) {
    purchasesCurrentPage = page;
    const startDate = document.getElementById('purchasesStartDate')?.value;
    const endDate = document.getElementById('purchasesEndDate')?.value;
    
    const params = new URLSearchParams({ page, limit: PAGE_LIMIT });
    if (startDate) params.append('startDate', startDate);
    if (endDate) params.append('endDate', endDate);
    
    const result = await api('/api/purchases?' + params.toString());
    if (!result.success) return;
    
    // Load suppliers and products for purchase modal dropdowns
    await loadSuppliers();
    await loadProducts();
    
    allPurchases = result.data || [];
    purchasesTotalPages = result.pages || 1;
    
    renderPurchasesTable();
    renderPagination('purchasesPagination', purchasesCurrentPage, purchasesTotalPages, loadPurchases);
}

function filterPurchasesTable() {
    const searchInput = document.getElementById('purchasesSearchInput');
    if (!searchInput || !allPurchases) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        renderPurchasesTableWithData(allPurchases);
    } else {
        const filtered = allPurchases.filter(p => {
            const searchText = `${p.invoiceNumber || ''} ${p.supplierName || ''} ${formatDateTime(p.createdAt) || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
        renderPurchasesTableWithData(filtered);
    }
}

function renderPurchasesTable() {
    renderPurchasesTableWithData(allPurchases);
}

function renderPurchasesTableWithData(purchases) {
    const tbody = document.getElementById('purchasesTableBody');
    if (!tbody) return;
    
    if (!purchases || purchases.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Hakuna matokeo yaliyopatikana</td></tr>';
        return;
    }

    tbody.innerHTML = purchases.map((p, index) => {
        const paid = Number(p.totalPaid ?? p.amountPaid ?? 0) || 0;
        const total = Number(p.totalAmount ?? p.subtotal ?? 0) || 0;
        const remaining = Number(p.remainingBalance ?? p.remaining ?? Math.max(0, total - paid)) || 0;
        const names = Array.isArray(p.productNames) && p.productNames.length
            ? p.productNames
            : (p.items || []).map((it) => it.productName).filter(Boolean);
        const bidhaa = names.slice(0, 2).join(', ')
            + (names.length > 2 ? ` <span class="text-muted">+${names.length - 2}</span>` : '');
        const qty = p.totalQty != null
            ? p.totalQty
            : (p.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
        const personnel = p.deliveredByName
            ? `<div>${escapeHtml(p.deliveredByName)}</div>${p.deliveredByPhone ? `<div class="small text-muted">${escapeHtml(p.deliveredByPhone)}</div>` : ''}`
            : '<span class="text-muted">—</span>';
        let statusChip = 'bg-secondary';
        let statusLabel = 'Deni';
        if (remaining <= 0 && total > 0) {
            statusChip = 'bg-success';
            statusLabel = 'Imelipwa';
        } else if (paid > 0) {
            statusChip = 'bg-warning text-dark';
            statusLabel = 'Sehemu';
        }
        const canLipa = remaining > 0.009;

        return `
        <tr>
            <td>${index + 1}</td>
            <td>${escapeHtml(p.supplierName || '—')}</td>
            <td>${personnel}</td>
            <td>${bidhaa || '—'}</td>
            <td>${qty}</td>
            <td>${formatCurrency(total)}</td>
            <td>${formatCurrency(paid)}</td>
            <td>
                <span class="${remaining > 0 ? 'text-danger fw-semibold' : ''}">${formatCurrency(remaining)}</span>
                <div><span class="badge ${statusChip}">${statusLabel}</span></div>
            </td>
            <td class="text-nowrap">
                <button class="btn btn-sm btn-success ${canLipa ? '' : 'disabled'}" ${canLipa ? '' : 'disabled'}
                    onclick="openLipaPurchase('${p.id}')" title="Lipa">
                    <i class="bi bi-cash-coin"></i> Lipa
                </button>
                <button class="btn btn-sm btn-outline-primary" onclick="openPurchaseReceipts('${p.id}')" title="Risiti">
                    <i class="bi bi-receipt"></i>
                </button>
                <button class="btn btn-sm btn-outline-secondary" onclick="viewPurchaseDetails('${p.id}')" title="Maelezo">
                    <i class="bi bi-eye"></i>
                </button>
            </td>
        </tr>
        `;
    }).join('');
}

async function viewPurchaseDetails(purchaseId) {
    const result = await api(`/api/purchases/${purchaseId}`);
    if (!result.success) {
        showToast('Hitilafu katika kupata maelezo ya manunuzi', 'danger');
        return;
    }
    
    const purchase = result.data;
    const paymentMethodLabels = {
        'cash': 'Cash',
        'bank': 'Bank Transfer',
        'mpesa': 'M-Pesa',
        'airtel': 'Airtel Money',
        'tigo': 'Tigo Pesa',
        'halopesa': 'Halo Pesa'
    };
    
    function formatPaymentMethod(method) {
        if (paymentMethodLabels[method]) {
            return paymentMethodLabels[method];
        }
        return method ? method.split('_').map(word => 
            word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
        ).join(' ') : '-';
    }
    
    const modalHtml = `
        <div class="modal fade" id="purchaseDetailModal" tabindex="-1">
            <div class="modal-dialog modal-lg">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title">Maelezo ya Manunuzi - ${purchase.invoiceNumber}</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">
                        <div class="row mb-4">
                            <div class="col-md-6">
                                <h6>Taarifa za Msambazaji</h6>
                                <p class="mb-1"><strong>Jina:</strong> ${purchase.supplierName}</p>
                                ${purchase.supplierDetails ? `
                                    <p class="mb-1"><strong>Simu:</strong> ${purchase.supplierDetails.phone || '-'}</p>
                                    <p class="mb-1"><strong>Email:</strong> ${purchase.supplierDetails.email || '-'}</p>
                                ` : ''}
                            </div>
                            <div class="col-md-6">
                                <h6>Taarifa za Manunuzi</h6>
                                <p class="mb-1"><strong>Tarehe:</strong> ${formatDateTime(purchase.createdAt)}</p>
                                <p class="mb-1"><strong>Invoice:</strong> ${purchase.invoiceNumber}</p>
                                <p class="mb-1"><strong>Jumla:</strong> ${formatCurrency(purchase.totalAmount)}</p>
                                <p class="mb-1">
                                    <strong>Aina ya Malipo:</strong> 
                                    <span class="badge bg-${purchase.paymentType === 'credit' ? 'warning' : 'success'}">
                                        ${purchase.paymentType === 'credit' ? 'Mkopo' : 'Cash'}
                                    </span>
                                </p>
                                ${purchase.paymentType === 'cash' ? `
                                    <p class="mb-1"><strong>Njia ya Malipo:</strong> ${formatPaymentMethod(purchase.paymentMethod)}</p>
                                ` : ''}
                            </div>
                        </div>
                        
                        ${purchase.paymentType === 'credit' ? `
                            <div class="alert alert-info mb-4">
                                <h6>Hali ya Deni</h6>
                                <div class="row">
                                    <div class="col-md-4">
                                        <p class="mb-1"><strong>Jumla ya Deni:</strong> ${formatCurrency(purchase.totalAmount)}</p>
                                    </div>
                                    <div class="col-md-4">
                                        <p class="mb-1"><strong>Kiasi Kilicholipwa:</strong> ${formatCurrency(purchase.totalPaid)}</p>
                                    </div>
                                    <div class="col-md-4">
                                        <p class="mb-1"><strong>Deni Baki:</strong> <span class="text-danger fw-bold">${formatCurrency(purchase.remainingBalance)}</span></p>
                                    </div>
                                </div>
                            </div>
                            
                            ${purchase.paymentHistory && purchase.paymentHistory.length > 0 ? `
                                <h6 class="mb-3">Historia ya Malipo</h6>
                                <div class="table-responsive">
                                    <table class="table table-sm">
                                        <thead>
                                            <tr>
                                                <th>Tarehe</th>
                                                <th>Kiasi</th>
                                                <th>Njia ya Malipo</th>
                                                <th>Reference</th>
                                                <th>Maelezo</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            ${purchase.paymentHistory.map(payment => `
                                                <tr>
                                                    <td>${formatDateTime(payment.createdAt)}</td>
                                                    <td>${formatCurrency(payment.amount)}</td>
                                                    <td>${formatPaymentMethod(payment.paymentMethod)}</td>
                                                    <td>${payment.reference || '-'}</td>
                                                    <td>${payment.notes || '-'}</td>
                                                </tr>
                                            `).join('')}
                                        </tbody>
                                    </table>
                                </div>
                            ` : '<p class="text-muted">Bado hakuna malipo yaliyorekodiwa</p>'}
                        ` : ''}
                        
                        <h6 class="mb-3">Bidhaa Zinazonunuliwa</h6>
                        <div class="table-responsive">
                            <table class="table table-sm">
                                <thead>
                                    <tr>
                                        <th>Bidhaa</th>
                                        <th>Kiasi</th>
                                        <th>Bei ya Ununuzi</th>
                                        <th>Jumla</th>
                                        <th>Batch</th>
                                        ${purchase.items.some(item => item.expiryDate) ? '<th>Expiry</th>' : ''}
                                    </tr>
                                </thead>
                                <tbody>
                                    ${purchase.items.map(item => `
                                        <tr>
                                            <td>${item.productName || 'N/A'}</td>
                                            <td>${item.quantity} ${item.productUnit || 'pcs'}</td>
                                            <td>${formatCurrency(item.costPrice)}</td>
                                            <td>${formatCurrency(item.quantity * item.costPrice)}</td>
                                            <td>${item.batchNumber || '-'}</td>
                                            ${item.expiryDate ? `<td>${formatDate(item.expiryDate)}</td>` : ''}
                                        </tr>
                                    `).join('')}
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <td colspan="${purchase.items.some(item => item.expiryDate) ? '5' : '4'}" class="text-end fw-bold">JUMLA:</td>
                                        <td class="fw-bold">${formatCurrency(purchase.totalAmount)}</td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                        
                        ${purchase.notes ? `
                            <div class="mt-3">
                                <h6>Maelezo</h6>
                                <p class="text-muted">${purchase.notes}</p>
                            </div>
                        ` : ''}
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Funga</button>
                    </div>
                </div>
            </div>
        </div>
    `;
    
    // Remove existing modal if any
    const existingModal = document.getElementById('purchaseDetailModal');
    if (existingModal) {
        existingModal.remove();
    }
    
    // Add modal to body
    document.body.insertAdjacentHTML('beforeend', modalHtml);
    
    // Show modal
    const modal = new bootstrap.Modal(document.getElementById('purchaseDetailModal'));
    modal.show();
    
    // Clean up when modal is hidden
    document.getElementById('purchaseDetailModal').addEventListener('hidden.bs.modal', function() {
        this.remove();
    });
}

async function showPurchaseModal() {
    try {
        purchaseItems = [];
        document.getElementById('purchaseInvoice').value = '';
        document.getElementById('purchaseNotes').value = '';
        document.getElementById('purchasePaymentType').value = 'cash';
        const receiptEl = document.getElementById('purchaseReceipt');
        if (receiptEl) receiptEl.value = '';
        const deliveredName = document.getElementById('purchaseDeliveredByName');
        if (deliveredName) deliveredName.value = '';
        const deliveredPhone = document.getElementById('purchaseDeliveredByPhone');
        if (deliveredPhone) deliveredPhone.value = '';
        const amountPaid = document.getElementById('purchaseAmountPaid');
        if (amountPaid) amountPaid.value = '';
        updatePurchasePaymentMethodVisibility();
        
        // Load dropdowns and payment methods before showing modal
        await Promise.all([
            loadSupplierOptions('purchaseSupplier'),
            populatePaymentMethods()
        ]);
        
        // Ensure products are loaded for search
        if (!products || products.length === 0) {
            await loadProducts();
        }
        
        // Clear product search field
        document.getElementById('purchaseProduct').value = '';
        document.getElementById('purchaseProductSearch').value = '';
        document.getElementById('purchaseProductList').innerHTML = '';
        document.getElementById('purchaseProductList').style.display = 'none';
        
        document.getElementById('purchasePaymentMethod').value = 'cash';
        
        renderPurchaseItems();
        
        // Show modal after dropdowns are loaded
        const modalElement = document.getElementById('purchaseModal');
        const modal = new bootstrap.Modal(modalElement);
        modal.show();
    } catch (error) {
        console.error('Error opening purchase modal:', error);
        showToast('Hitilafu katika kufungua fomu ya manunuzi', 'danger');
    }
}

function updatePurchasePaymentMethodVisibility() {
    const paymentType = document.getElementById('purchasePaymentType')?.value;
    const paymentMethodContainer = document.getElementById('purchasePaymentMethodContainer');
    const paymentMethod = document.getElementById('purchasePaymentMethod');
    const paymentMethodOther = document.getElementById('purchasePaymentMethodOther');
    const amountPaidContainer = document.getElementById('purchaseAmountPaidContainer');
    const receiptContainer = document.getElementById('purchaseReceiptContainer');
    
    if (!paymentMethodContainer || !paymentMethod) return;

    if (paymentType === 'cash' || paymentType === 'partial') {
        paymentMethodContainer.style.display = 'block';
        paymentMethod.required = paymentType === 'cash';
        handlePaymentMethodChange();
        if (receiptContainer) receiptContainer.style.display = 'block';
    } else {
        paymentMethodContainer.style.display = 'none';
        paymentMethod.required = false;
        paymentMethod.value = '';
        if (paymentMethodOther) {
            paymentMethodOther.style.display = 'none';
            paymentMethodOther.value = '';
        }
        // Credit deposit may still attach a receipt if they pay later via Lipa;
        // keep optional for credit in case of advance — plan: optional for credit deposit
        if (receiptContainer) receiptContainer.style.display = 'block';
    }

    if (amountPaidContainer) {
        amountPaidContainer.style.display = paymentType === 'partial' ? 'block' : 'none';
    }
}

function handlePaymentMethodChange() {
    const paymentMethod = document.getElementById('purchasePaymentMethod').value;
    const paymentMethodOther = document.getElementById('purchasePaymentMethodOther');
    
    if (paymentMethod === 'other') {
        paymentMethodOther.style.display = 'block';
        paymentMethodOther.required = true;
    } else {
        paymentMethodOther.style.display = 'none';
        paymentMethodOther.required = false;
        paymentMethodOther.value = '';
    }
}

async function loadPaymentMethods() {
    const result = await api('/api/settings');
    if (!result.success) return [];
    
    const settings = result.data;
    return settings.paymentMethods || ['cash', 'bank', 'mpesa', 'airtel', 'tigo', 'halopesa'];
}

async function populatePaymentMethods() {
    const paymentMethodSelect = document.getElementById('purchasePaymentMethod');
    if (!paymentMethodSelect) return;
    
    const paymentMethods = await loadPaymentMethods();
    const paymentMethodLabels = {
        'cash': 'Cash (Pesa taslimu)',
        'bank': 'Bank Transfer',
        'mpesa': 'M-Pesa',
        'airtel': 'Airtel Money',
        'tigo': 'Tigo Pesa',
        'halopesa': 'Halo Pesa'
    };
    
    // Helper to format custom method names
    function formatMethodName(method) {
        if (paymentMethodLabels[method]) {
            return paymentMethodLabels[method];
        }
        // Convert snake_case to Title Case with spaces
        return method.split('_').map(word => 
            word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
        ).join(' ');
    }
    
    // Get current value before updating
    const currentValue = paymentMethodSelect.value;
    
    // Clear and populate with saved methods
    paymentMethodSelect.innerHTML = '';
    
    paymentMethods.forEach(method => {
        const option = document.createElement('option');
        option.value = method;
        option.textContent = formatMethodName(method);
        paymentMethodSelect.appendChild(option);
    });
    
    // Add "Other" option
    const otherOption = document.createElement('option');
    otherOption.value = 'other';
    otherOption.textContent = 'Nyingine';
    paymentMethodSelect.appendChild(otherOption);
    
    // Restore previous value if it exists
    if (currentValue && Array.from(paymentMethodSelect.options).some(opt => opt.value === currentValue)) {
        paymentMethodSelect.value = currentValue;
    }
}

function addPurchaseItem() {
    const productId = document.getElementById('purchaseProduct').value;
    const quantity = parseInt(document.getElementById('purchaseQty').value);
    const costPrice = parseFloat(document.getElementById('purchaseCostPrice').value);
    const sellRaw = document.getElementById('purchaseSellPrice')?.value;
    const sellPrice = sellRaw === '' || sellRaw == null
        ? null
        : parseFloat(sellRaw);
    const batchNumber = document.getElementById('purchaseBatch').value;
    const expiryDate = document.getElementById('purchaseExpiry').value;
    
    if (!productId || !quantity || !(costPrice >= 0) || Number.isNaN(costPrice)) {
        showToast('Jaza bidhaa, kiasi, na bei ya kununua', 'danger');
        return;
    }
    if (sellPrice != null && (Number.isNaN(sellPrice) || sellPrice < 0)) {
        showToast('Bei ya kuuza si sahihi', 'danger');
        return;
    }
    
    const product = products.find(p => p.id === productId);
    
    purchaseItems.push({
        productId,
        productName: product ? product.name : 'N/A',
        quantity,
        costPrice,
        sellPrice: sellPrice != null ? sellPrice : (product ? Number(product.retailPrice || product.price || 0) : null),
        batchNumber,
        expiryDate,
        total: quantity * costPrice
    });
    
    // Clear inputs
    document.getElementById('purchaseProduct').value = '';
    document.getElementById('purchaseProductSearch').value = '';
    document.getElementById('purchaseProductList').innerHTML = '';
    document.getElementById('purchaseProductList').style.display = 'none';
    document.getElementById('purchaseQty').value = '';
    document.getElementById('purchaseCostPrice').value = '';
    const sellEl = document.getElementById('purchaseSellPrice');
    if (sellEl) sellEl.value = '';
    document.getElementById('purchaseBatch').value = '';
    document.getElementById('purchaseExpiry').value = '';
    
    renderPurchaseItems();
}

let purchaseProducts = [];

function showPurchaseProductList() {
    const list = document.getElementById('purchaseProductList');
    const searchInput = document.getElementById('purchaseProductSearch');
    if (!list || !searchInput) return;
    
    const searchTerm = (searchInput.value || '').trim();
    
    // If input is empty or has value, filter and show
    if (searchTerm === '') {
        // Show all products when input is empty
        filterPurchaseProducts('');
    } else {
        // Filter based on current search term
        filterPurchaseProducts(searchTerm);
    }
}

function hidePurchaseProductList() {
    const list = document.getElementById('purchaseProductList');
    if (list) {
        list.style.display = 'none';
    }
}

function filterPurchaseProducts(searchTerm) {
    const list = document.getElementById('purchaseProductList');
    const hiddenInput = document.getElementById('purchaseProduct');
    const searchInput = document.getElementById('purchaseProductSearch');
    if (!list || !hiddenInput || !searchInput) return;
    
    const term = (searchTerm || '').toLowerCase().trim();
    
    // Filter active products
    const activeProducts = products.filter(p => p.status === 'active');
    
    // If search is empty, show all products (but don't clear selection)
    const filtered = term === '' 
        ? activeProducts.slice(0, 20)
        : activeProducts.filter(p => {
            const searchText = `${p.name || ''} ${p.sku || ''}`.toLowerCase();
            return searchText.includes(term);
        }).slice(0, 20);
    
    purchaseProducts = filtered;
    
    if (filtered.length === 0) {
        list.innerHTML = '<div class="dropdown-item-text text-muted">Hakuna bidhaa zilizopatikana</div>';
        list.style.display = 'block';
        return;
    }
    
    // Show filtered products - escape product names properly for onclick
    list.innerHTML = filtered.map(p => {
        const safeName = (p.name || '').replace(/'/g, "&#39;").replace(/"/g, '&quot;').replace(/\n/g, ' ');
        const productId = p.id || '';
        const stock = p.currentStock || 0;
        const unit = p.unit || 'pcs';
        return `
            <a class="dropdown-item" href="#" onclick="selectPurchaseProduct('${productId}', '${safeName}', '${stock}', '${unit}'); event.stopPropagation(); return false;" onmousedown="event.preventDefault();">
                <div class="fw-bold">${p.name || 'N/A'}</div>
                <small class="text-muted">SKU: ${p.sku || 'N/A'} | Stock: ${stock} ${unit}</small>
            </a>
        `;
    }).join('');
    
    list.style.display = 'block';
}

function selectPurchaseProduct(productId, productName, currentStock, unit) {
    try {
        const hiddenInput = document.getElementById('purchaseProduct');
        const searchInput = document.getElementById('purchaseProductSearch');
        const list = document.getElementById('purchaseProductList');
        
        if (!hiddenInput || !searchInput) {
            console.error('Purchase product inputs not found');
            return;
        }
        
        // Decode HTML entities in product name
        const decodedName = productName.replace(/&#39;/g, "'").replace(/&quot;/g, '"');
        
        // Set the hidden input with product ID
        hiddenInput.value = productId || '';
        
        // Set the visible search input with product name and stock info
        searchInput.value = decodedName ? `${decodedName} (${currentStock || 0} ${unit || 'pcs'})` : '';
        
        // Hide the dropdown
        if (list) {
            list.style.display = 'none';
            list.innerHTML = '';
        }
        
        // Prefill buying / selling from the product catalog
        const product = products.find((p) => String(p.id) === String(productId));
        const costEl = document.getElementById('purchaseCostPrice');
        const sellEl = document.getElementById('purchaseSellPrice');
        if (product && costEl) {
            costEl.value = String(product.costPrice ?? '');
        }
        if (product && sellEl) {
            sellEl.value = String(product.retailPrice ?? product.price ?? '');
        }
        
        // Focus back on the search input (optional - helps with UX)
        searchInput.focus();
    } catch (error) {
        console.error('Error selecting purchase product:', error);
        showToast('Hitilafu katika kuchagua bidhaa', 'danger');
    }
}

function removePurchaseItem(index) {
    purchaseItems.splice(index, 1);
    renderPurchaseItems();
}

function renderPurchaseItems() {
    const container = document.getElementById('purchaseItemsList');
    const totalEl = document.getElementById('purchaseTotal');
    
    if (container) {
        container.innerHTML = purchaseItems.map((item, index) => `
            <tr>
                <td>${item.productName}</td>
                <td>${item.quantity}</td>
                <td>${formatCurrency(item.costPrice)}</td>
                <td>${item.sellPrice != null ? formatCurrency(item.sellPrice) : '—'}</td>
                <td>${formatCurrency(item.total)}</td>
                <td>
                    <button class="btn btn-sm btn-danger btn-icon" onclick="removePurchaseItem(${index})">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="6" class="text-center text-muted">Hakuna bidhaa</td></tr>';
    }
    
    const total = purchaseItems.reduce((sum, item) => sum + item.total, 0);
    if (totalEl) {
        totalEl.textContent = formatCurrency(total);
    }
}

async function savePurchase() {
    if (purchaseItems.length === 0) {
        showToast('Ongeza bidhaa kwanza', 'danger');
        return;
    }
    
    const supplierId = document.getElementById('purchaseSupplier').value;
    if (!supplierId) {
        showToast('Chagua msambazaji', 'danger');
        return;
    }
    
    const paymentType = document.getElementById('purchasePaymentType').value;
    if (!paymentType) {
        showToast('Chagua aina ya malipo', 'danger');
        return;
    }
    
    let paymentMethod = null;
    if (paymentType === 'cash' || paymentType === 'partial') {
        const selectedMethod = document.getElementById('purchasePaymentMethod').value;
        if (paymentType === 'cash' && !selectedMethod) {
            showToast('Chagua njia ya malipo', 'danger');
            return;
        }
        
        if (selectedMethod === 'other') {
            const otherMethod = document.getElementById('purchasePaymentMethodOther').value.trim();
            if (!otherMethod) {
                showToast('Andika njia ya malipo', 'danger');
                return;
            }
            paymentMethod = otherMethod.toLowerCase().replace(/\s+/g, '_');
        } else {
            paymentMethod = selectedMethod || 'cash';
        }
    }

    const total = purchaseItems.reduce((sum, item) => sum + item.total, 0);
    let amountPaid = null;
    if (paymentType === 'cash') {
        amountPaid = total;
    } else if (paymentType === 'partial') {
        amountPaid = parseFloat(document.getElementById('purchaseAmountPaid')?.value || '0') || 0;
        if (amountPaid <= 0) {
            showToast('Weka kiasi tulicholipa', 'danger');
            return;
        }
        if (amountPaid >= total) {
            showToast('Kwa malipo kamili chagua Cash', 'warning');
            return;
        }
    } else {
        amountPaid = 0;
    }

    const fd = new FormData();
    fd.append('supplierId', supplierId);
    fd.append('paymentType', paymentType);
    if (paymentMethod) fd.append('paymentMethod', paymentMethod);
    fd.append('amountPaid', String(amountPaid));
    const invoice = document.getElementById('purchaseInvoice').value.trim();
    if (invoice) fd.append('invoiceNumber', invoice);
    const notes = document.getElementById('purchaseNotes').value.trim();
    if (notes) fd.append('notes', notes);
    const deliveredByName = document.getElementById('purchaseDeliveredByName')?.value?.trim();
    if (deliveredByName) fd.append('deliveredByName', deliveredByName);
    const deliveredByPhone = document.getElementById('purchaseDeliveredByPhone')?.value?.trim();
    if (deliveredByPhone) fd.append('deliveredByPhone', deliveredByPhone);
    fd.append('items', JSON.stringify(purchaseItems.map(item => ({
        productId: item.productId,
        quantity: item.quantity,
        costPrice: item.costPrice,
        sellPrice: item.sellPrice,
        batchNumber: item.batchNumber,
        expiryDate: item.expiryDate
    }))));
    const receiptFile = document.getElementById('purchaseReceipt')?.files?.[0];
    if (receiptFile && amountPaid > 0) {
        fd.append('receipt', receiptFile);
    }

    const result = await api('/api/purchases', {
        method: 'POST',
        body: fd,
    });
    
    if (result.success) {
        showToast(result.message || 'Manunuzi yamehifadhiwa');
        bootstrap.Modal.getInstance(document.getElementById('purchaseModal')).hide();
        purchaseItems = [];
        const receiptEl = document.getElementById('purchaseReceipt');
        if (receiptEl) receiptEl.value = '';
        await loadPurchases();
        await loadProducts();
    } else {
        showToast(result.message, 'danger');
    }
}

// =========================
// MANUNUZI LIPA + RISITI + STATEMENT
// =========================
let currentSupplierStatementId = null;
let currentSupplierStatementPreset = 'month';
let currentSupplierStatementDebt = 0;
let currentSupplierStatementName = '';

async function openLipaPurchase(purchaseId) {
    const result = await api(`/api/purchases/${purchaseId}`);
    if (!result.success) {
        showToast(result.message || 'Imeshindikana', 'danger');
        return;
    }
    const p = result.data;
    const remaining = Number(p.remainingBalance ?? p.remaining ?? 0) || 0;
    document.getElementById('lipaPurchaseId').value = purchaseId;
    document.getElementById('lipaPurchaseSupplier').textContent = p.supplierName || 'Msambazaji';
    document.getElementById('lipaPurchaseRemaining').textContent = formatCurrency(remaining);
    document.getElementById('lipaAmount').value = remaining > 0 ? String(Math.round(remaining)) : '';
    document.getElementById('lipaAmount').max = remaining;
    document.getElementById('lipaPaidAt').value = new Date().toISOString().slice(0, 10);
    document.getElementById('lipaNotes').value = '';
    document.getElementById('lipaReceipt').value = '';
    document.getElementById('lipaMethod').value = 'cash';
    new bootstrap.Modal(document.getElementById('lipaPurchaseModal')).show();
}

async function submitLipaPurchase() {
    const id = document.getElementById('lipaPurchaseId').value;
    const amount = parseFloat(document.getElementById('lipaAmount').value || '0');
    if (!id || !(amount > 0)) {
        showToast('Weka kiasi sahihi', 'danger');
        return;
    }

    const fd = new FormData();
    fd.append('amount', String(amount));
    fd.append('paid_at', document.getElementById('lipaPaidAt').value || new Date().toISOString().slice(0, 10));
    fd.append('payment_method', document.getElementById('lipaMethod').value || 'cash');
    const notes = document.getElementById('lipaNotes').value.trim();
    if (notes) fd.append('notes', notes);
    const file = document.getElementById('lipaReceipt').files?.[0];
    if (file) fd.append('receipt', file);

    try {
        const res = await fetch(`/api/purchases/${id}/payments`, {
            method: 'POST',
            body: fd,
            credentials: 'same-origin',
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.success === false) {
            const detail = json.errors && Object.values(json.errors).flat().filter(Boolean)[0];
            showToast(detail || json.message || 'Lipa imeshindikana', 'danger');
            return;
        }
        showToast('Malipo yamehifadhiwa');
        bootstrap.Modal.getInstance(document.getElementById('lipaPurchaseModal'))?.hide();
        await loadPurchases();
    } catch (e) {
        showToast('Hitilafu ya mtandao', 'danger');
    }
}

let currentPurchasePaymentsCache = [];
let currentPurchaseReceiptsPurchaseId = null;

async function openPurchaseReceipts(purchaseId) {
    const body = document.getElementById('purchaseReceiptsBody');
    body.innerHTML = '<p class="text-muted">Inapakia...</p>';
    currentPurchaseReceiptsPurchaseId = purchaseId;
    new bootstrap.Modal(document.getElementById('purchaseReceiptsModal')).show();

    const result = await api(`/api/purchases/${purchaseId}/payments`);
    if (!result.success) {
        body.innerHTML = `<p class="text-danger">${escapeHtml(result.message || 'Imeshindikana')}</p>`;
        return;
    }
    const payments = result.data || [];
    currentPurchasePaymentsCache = payments;
    if (!payments.length) {
        body.innerHTML = '<p class="text-muted mb-0">Bado hakuna malipo yaliyorekodiwa</p>';
        return;
    }

    const canEdit = currentUser && ['admin', 'storekeeper', 'super_admin', 'owner'].includes(currentUser.role);
    body.innerHTML = payments.map((pay) => {
        const receipt = pay.receiptUrl || pay.receipt_url;
        const isPdf = receipt && String(receipt).toLowerCase().includes('.pdf');
        const media = receipt
            ? (isPdf
                ? `<a href="${escapeHtml(receipt)}" target="_blank" class="btn btn-sm btn-outline-secondary mt-2"><i class="bi bi-file-earmark-pdf"></i> Fungua PDF</a>`
                : `<div class="mt-2"><a href="${escapeHtml(receipt)}" target="_blank"><img src="${escapeHtml(receipt)}" alt="Risiti" style="max-width:100%;max-height:220px;border:1px solid #ddd;border-radius:4px;"></a></div>`)
            : '<div class="small text-muted mt-1">Hakuna faili la risiti</div>';
        const paidAt = pay.paidAt || pay.paid_at || pay.createdAt;
        return `
            <div class="border rounded p-3 mb-3">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <div>
                        <div class="fw-semibold">${formatCurrency(pay.amount)}</div>
                        <div class="small text-muted">${formatDateTime(paidAt)} · ${escapeHtml(pay.paymentMethod || pay.payment_method || '—')}</div>
                        ${pay.reference ? `<div class="small">Ref: ${escapeHtml(pay.reference)}</div>` : ''}
                        ${pay.notes ? `<div class="small mt-1">${escapeHtml(pay.notes)}</div>` : ''}
                    </div>
                    ${canEdit ? `
                    <div class="btn-group btn-group-sm">
                        <button class="btn btn-outline-primary" onclick="openEditPurchasePayment('${purchaseId}', '${pay.id}')" title="Hariri"><i class="bi bi-pencil"></i></button>
                        <button class="btn btn-outline-danger" onclick="deletePurchasePayment('${purchaseId}', '${pay.id}')" title="Futa"><i class="bi bi-trash"></i></button>
                    </div>` : ''}
                </div>
                ${media}
            </div>
        `;
    }).join('');
}

async function openEditPurchasePaymentFromStatement(purchaseId, paymentId) {
    const result = await api(`/api/purchases/${purchaseId}/payments`);
    if (!result.success) {
        showToast(result.message || 'Imeshindikana kupata malipo', 'danger');
        return;
    }
    currentPurchasePaymentsCache = result.data || [];
    currentPurchaseReceiptsPurchaseId = purchaseId;
    openEditPurchasePayment(purchaseId, paymentId);
}

function openEditPurchasePayment(purchaseId, paymentId) {
    const payment = currentPurchasePaymentsCache.find((p) => String(p.id) === String(paymentId));
    if (!payment) {
        showToast('Malipo hayapatikani', 'danger');
        return;
    }
    document.getElementById('editPurchasePaymentPurchaseId').value = purchaseId;
    document.getElementById('editPurchasePaymentId').value = payment.id;
    document.getElementById('editPurchasePaymentAmount').value = payment.amount ?? '';
    document.getElementById('editPurchasePaymentMethod').value = payment.paymentMethod || payment.payment_method || 'cash';
    document.getElementById('editPurchasePaymentReference').value = payment.reference || '';
    document.getElementById('editPurchasePaymentNotes').value = payment.notes || '';
    const paidAt = payment.paidAt || payment.paid_at;
    document.getElementById('editPurchasePaymentPaidAt').value = paidAt
        ? String(paidAt).slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    document.getElementById('editPurchasePaymentReceipt').value = '';
    new bootstrap.Modal(document.getElementById('editPurchasePaymentModal')).show();
}

async function submitEditPurchasePayment() {
    const purchaseId = document.getElementById('editPurchasePaymentPurchaseId').value;
    const paymentId = document.getElementById('editPurchasePaymentId').value;
    const amount = parseFloat(document.getElementById('editPurchasePaymentAmount').value || '0');
    if (!purchaseId || !paymentId || !(amount > 0)) {
        showToast('Weka kiasi sahihi', 'danger');
        return;
    }

    const fd = new FormData();
    fd.append('amount', String(amount));
    fd.append('payment_method', document.getElementById('editPurchasePaymentMethod').value || 'cash');
    const reference = document.getElementById('editPurchasePaymentReference').value.trim();
    fd.append('reference', reference);
    const notes = document.getElementById('editPurchasePaymentNotes').value.trim();
    fd.append('notes', notes);
    const paidAt = document.getElementById('editPurchasePaymentPaidAt').value;
    if (paidAt) fd.append('paid_at', paidAt);
    const file = document.getElementById('editPurchasePaymentReceipt').files?.[0];
    if (file) fd.append('receipt', file);

    const result = await api(`/api/purchases/${purchaseId}/payments/${paymentId}`, {
        method: 'PUT',
        body: fd,
    });

    if (result.success) {
        showToast(result.message || 'Malipo yamehaririwa');
        bootstrap.Modal.getInstance(document.getElementById('editPurchasePaymentModal'))?.hide();
        await refreshAfterPurchasePaymentChange(purchaseId);
    } else {
        showToast(result.message || 'Hariri imeshindikana', 'danger');
    }
}

async function refreshAfterPurchasePaymentChange(purchaseId) {
    if (purchaseId && document.getElementById('purchaseReceiptsModal')?.classList.contains('show')) {
        await openPurchaseReceipts(purchaseId);
    }
    await loadPurchases();
    if (document.getElementById('page-supplier-statement')?.classList.contains('active')
        && currentSupplierStatementId) {
        await loadSupplierStatement(
            currentSupplierStatementId,
            currentSupplierStatementPreset || 'month'
        );
    }
    if (document.getElementById('page-dashboard')?.classList.contains('active')
        && currentUser?.role === 'super_admin') {
        await loadSuperAdminDashboard();
    }
    if (document.getElementById('page-suppliers')?.classList.contains('active')) {
        await loadSuppliers();
    }
}

async function deletePurchasePayment(purchaseId, paymentId) {
    if (!purchaseId || !paymentId) return;
    if (!confirm('Una uhakika unataka kufuta malipo haya? Deni la msambazaji litarudi.')) {
        return;
    }
    const result = await api(`/api/purchases/${purchaseId}/payments/${paymentId}`, {
        method: 'DELETE',
    });
    if (result.success) {
        showToast(result.message || 'Malipo yamefutwa');
        await refreshAfterPurchasePaymentChange(purchaseId);
    } else {
        showToast(result.message || 'Kufuta kumeshindikana', 'danger');
    }
}

function openSupplierStatement(supplierId) {
    currentSupplierStatementId = supplierId;
    currentSupplierStatementPreset = 'month';
    navigateTo('supplier-statement', true);
}

async function loadSupplierStatementPreset(preset) {
    currentSupplierStatementPreset = preset;
    document.querySelectorAll('#supplierStatementPresets [data-preset]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.preset === preset);
    });
    if (currentSupplierStatementId) {
        await loadSupplierStatement(currentSupplierStatementId, preset);
    }
}

async function loadSupplierStatementCustom() {
    const from = document.getElementById('supplierStatementFrom')?.value;
    const to = document.getElementById('supplierStatementTo')?.value;
    if (!from || !to || !currentSupplierStatementId) {
        showToast('Chagua tarehe zote mbili', 'warning');
        return;
    }
    currentSupplierStatementPreset = 'custom';
    await loadSupplierStatement(currentSupplierStatementId, 'custom', from, to);
}

async function loadSupplierStatement(supplierId, preset = 'month', from, to) {
    const params = new URLSearchParams();
    if (preset === 'custom' && from && to) {
        params.set('from', from);
        params.set('to', to);
    } else {
        params.set('preset', preset || 'month');
    }
    const result = await api(`/api/suppliers/${supplierId}/statement?${params}`);
    if (!result.success) {
        showToast(result.message || 'Imeshindikana kupata taarifa', 'danger');
        return;
    }
    // proxyJson may wrap bare object as data
    const data = result.data || result;
    const supplier = data.supplier || {};
    document.getElementById('supplierStatementName').textContent = supplier.name || 'Msambazaji';
    document.getElementById('supplierStatementPhone').textContent = supplier.phone || '';
    document.getElementById('supplierStatementOpening').textContent =
        `Salio la mwanzo (deni): ${formatCurrency(data.opening_balance || 0)} · Kipindi: ${data.from} — ${data.to}`;
    if (data.from) document.getElementById('supplierStatementFrom').value = data.from;
    if (data.to) document.getElementById('supplierStatementTo').value = data.to;

    const tbody = document.getElementById('supplierStatementBody');
    const rows = data.rows || [];
    tbody.innerHTML = rows.length
        ? rows.map((row) => {
            const jumla = Number(row.jumla ?? row.debit ?? 0) || 0;
            const malipo = Number(row.malipo ?? row.credit ?? 0) || 0;
            const qty = row.quantity;
            // Bidhaa = product names only; payment rows use dashes (amount is under Malipo).
            const bidhaa = row.products ? String(row.products) : '—';
            return `
            <tr>
                <td>${escapeHtml(row.date || '')}</td>
                <td>${escapeHtml(row.delivered_by_name || '—')}</td>
                <td>${escapeHtml(row.delivered_by_phone || '—')}</td>
                <td>${escapeHtml(bidhaa)}</td>
                <td class="text-end">${qty != null && qty > 0 ? qty : '—'}</td>
                <td class="text-end">${malipo > 0 ? formatCurrency(malipo) : '—'}</td>
                <td class="text-end">${jumla > 0 ? formatCurrency(jumla) : '—'}</td>
                <td class="text-end fw-semibold">${formatCurrency(row.deni ?? row.balance)}</td>
                <td class="text-nowrap">
                    ${row.receipt_url
                        ? `<a class="btn btn-sm btn-outline-secondary" href="${escapeHtml(row.receipt_url)}" target="_blank" title="Risiti"><i class="bi bi-receipt"></i></a>`
                        : ''}
                    ${row.payment_id && row.purchase_id
                        ? `<button type="button" class="btn btn-sm btn-outline-primary" title="Hariri malipo" onclick="openEditPurchasePaymentFromStatement('${row.purchase_id}','${row.payment_id}')"><i class="bi bi-pencil"></i></button>
                           <button type="button" class="btn btn-sm btn-outline-danger" title="Futa malipo" onclick="deletePurchasePayment('${row.purchase_id}','${row.payment_id}')"><i class="bi bi-trash"></i></button>`
                        : ''}
                </td>
            </tr>`;
        }).join('')
        : '<tr><td colspan="9" class="text-center text-muted">Hakuna miamala</td></tr>';

    const t = data.totals || {};
    const remaining = Number(t.remaining || 0) || 0;
    currentSupplierStatementDebt = remaining;
    currentSupplierStatementName = supplier.name || 'Msambazaji';
    const payBtn = document.getElementById('supplierStatementPayBtn');
    if (payBtn) {
        payBtn.classList.toggle('d-none', remaining <= 0.009);
    }
    document.getElementById('supplierStatementTotals').innerHTML = `
        <div class="row text-end align-items-center g-2">
            <div class="col-md-3"><span class="text-muted">Uwasilishaji:</span> <strong>${formatCurrency(t.deliveries || 0)}</strong></div>
            <div class="col-md-3"><span class="text-muted">Kilicholipwa:</span> <strong>${formatCurrency(t.paid || 0)}</strong></div>
            <div class="col-md-3"><span class="text-muted">Deni lililobaki:</span> <strong class="text-danger">${formatCurrency(remaining)}</strong></div>
            <div class="col-md-3">
                ${remaining > 0.009
                    ? `<button type="button" class="btn btn-success btn-sm" onclick="payCurrentSupplierStatementDebt()"><i class="bi bi-cash-coin me-1"></i>Lipa deni</button>`
                    : ''}
            </div>
        </div>
    `;
}

function payCurrentSupplierStatementDebt() {
    if (!currentSupplierStatementId) {
        showToast('Chagua msambazaji kwanza', 'warning');
        return;
    }
    const debt = Number(currentSupplierStatementDebt || 0) || 0;
    if (debt <= 0.009) {
        showToast('Hakuna deni la kulipa', 'info');
        return;
    }
    showSupplierPaymentModal(
        String(currentSupplierStatementId),
        currentSupplierStatementName || 'Msambazaji',
        debt
    );
}

function printSupplierStatement() {
    if (!currentSupplierStatementId) return;
    const params = new URLSearchParams();
    const from = document.getElementById('supplierStatementFrom')?.value;
    const to = document.getElementById('supplierStatementTo')?.value;
    if (currentSupplierStatementPreset === 'custom' && from && to) {
        params.set('from', from);
        params.set('to', to);
    } else {
        params.set('preset', currentSupplierStatementPreset || 'month');
    }
    window.open(`/api/suppliers/${currentSupplierStatementId}/statement.pdf?${params}`, '_blank');
}

// =========================
// POS IMPROVEMENTS
// =========================
async function loadPOS() {
    // Clear any leftover modal backdrops that can block POS clicks
    document.querySelectorAll('.modal-backdrop').forEach((el) => el.remove());
    document.body.classList.remove('modal-open');
    document.body.style.removeProperty('overflow');
    document.body.style.removeProperty('padding-right');

    await loadProducts();
    await loadCustomers();
    await loadSuppliers();
    renderPOSProducts();
    renderCart();
    loadCustomerOptions();
    
    // Hide credit checkbox for reception role, show credit request instead
    const creditContainer = document.getElementById('posCreditCheckContainer');
    const creditRequestContainer = document.getElementById('posCreditRequestContainer');
    if (creditContainer && creditRequestContainer && currentUser && currentUser.role === 'reception') {
        creditContainer.style.display = 'none';
        creditRequestContainer.style.display = 'block';
    } else if (creditContainer && creditRequestContainer) {
        creditContainer.style.display = 'block';
        creditRequestContainer.style.display = 'none';
    }
    
    // Update button text for reception
    const completeBtn = document.querySelector('button[onclick="completeSale()"]');
    if (completeBtn && currentUser && currentUser.role === 'reception') {
        completeBtn.innerHTML = '<i class="bi bi-send me-2"></i>Wasilisha Agizo';
    } else if (completeBtn) {
        completeBtn.innerHTML = '<i class="bi bi-check-circle me-2"></i>Maliza Mauzo';
    }
    
    // Setup search (replace listener to avoid duplicates on re-entry)
    const searchInput = document.getElementById('posSearchProduct');
    if (searchInput) {
        searchInput.oninput = function() {
            const query = this.value.toLowerCase();
            renderPOSProducts(query);
        };
    }
}

function loadCustomerOptions() {
    // This function is kept for compatibility but no longer needed
    // Customer selection is now handled by searchable input
}

function filterPOSCustomers(searchTerm) {
    const list = document.getElementById('posCustomerList');
    const hiddenInput = document.getElementById('posCustomer');
    const searchInput = document.getElementById('posCustomerSearch');
    if (!list || !hiddenInput || !searchInput) return;
    
    // If search is cleared, show "Walk-in Customer" option but don't clear existing selection
    if (!searchTerm || searchTerm.trim() === '') {
        list.innerHTML = '<a class="dropdown-item" href="#" onclick="selectPOSCustomer(\'\', \'Walk-in Customer\'); return false;"><div class="fw-bold">Walk-in Customer</div></a>';
        list.style.display = 'block';
        return;
    }
    
    const term = searchTerm.toLowerCase().trim();
    
    // Filter active customers
    const activeCustomers = customers.filter(c => c.status !== 'inactive');
    
    // Filter by search term (name, business name, phone)
    const filtered = activeCustomers.filter(c => {
        const searchText = `${c.name || ''} ${c.businessName || ''} ${c.phone || ''}`.toLowerCase();
        return searchText.includes(term);
    });
    
    if (filtered.length === 0) {
        list.innerHTML = '<div class="dropdown-item-text text-muted">Hakuna mteja aliyepatikana</div>';
        list.style.display = 'block';
        return;
    }
    
    // Show filtered customers (limit to 20 for performance)
    list.innerHTML = filtered.slice(0, 20).map(c => `
        <a class="dropdown-item" href="#" onclick="selectPOSCustomer('${c.id}', '${(c.name || '').replace(/'/g, "\\'")}${c.businessName ? ' (' + (c.businessName || '').replace(/'/g, "\\'") + ')' : ''}'); return false;">
            <div class="fw-bold">${c.name || 'N/A'}</div>
            <small class="text-muted">${c.businessName || 'N/A'}${c.phone ? ' | ' + c.phone : ''}</small>
        </a>
    `).join('');
    
    list.style.display = 'block';
}

function showPOSCustomerList() {
    const list = document.getElementById('posCustomerList');
    const searchInput = document.getElementById('posCustomerSearch');
    if (!list || !searchInput) return;
    
    // If input is empty or matches the current selected value, show "Walk-in Customer" option
    const currentValue = searchInput.value.trim();
    if (!currentValue || currentValue === 'Walk-in Customer') {
        list.innerHTML = '<a class="dropdown-item" href="#" onclick="selectPOSCustomer(\'\', \'Walk-in Customer\'); return false;"><div class="fw-bold">Walk-in Customer</div></a>';
        list.style.display = 'block';
    } else if (list.innerHTML.trim() !== '') {
        // If there are already filtered results, just show them
        list.style.display = 'block';
    } else {
        // If no results but input has value, trigger filter
        filterPOSCustomers(currentValue);
    }
}

function hidePOSCustomerList() {
    const list = document.getElementById('posCustomerList');
    if (list) {
        list.style.display = 'none';
    }
}

function selectPOSCustomer(customerId, customerDisplayName) {
    const hiddenInput = document.getElementById('posCustomer');
    const searchInput = document.getElementById('posCustomerSearch');
    const list = document.getElementById('posCustomerList');
    
    // Set values - ensure customerDisplayName is set even if empty
    if (hiddenInput) {
        hiddenInput.value = customerId || '';
    }
    if (searchInput) {
        searchInput.value = customerDisplayName || 'Walk-in Customer';
    }
    if (list) {
        list.style.display = 'none';
    }
}

function renderPOSProducts(searchQuery = '') {
    const grid = document.getElementById('posProductGrid');
    if (!grid) {
        console.error('POS product grid element not found');
        return;
    }
    
    // Ensure products array exists
    if (!products || !Array.isArray(products)) {
        console.error('Products array not available');
        grid.innerHTML = '<p class="text-muted text-center p-4">Hakuna bidhaa (Inapakia...)</p>';
        return;
    }
    
    // Filter active products with stock > 0
    // Handle cases where currentStock might be undefined or null
    let filteredProducts = products.filter(p => {
        if (!p || p.status !== 'active') return false;
        const stock = p.currentStock || 0;
        return stock > 0;
    });
    
    if (searchQuery) {
        const query = searchQuery.toLowerCase().trim();
        filteredProducts = filteredProducts.filter(p => {
            const name = (p.name || '').toLowerCase();
            const sku = (p.sku || '').toLowerCase();
            const barcode = (p.barcode || '').toLowerCase();
            return name.includes(query) || sku.includes(query) || barcode.includes(query);
        });
    }
    
    if (filteredProducts.length === 0) {
        grid.innerHTML = '<p class="text-muted text-center p-4">Hakuna bidhaa zilizopatikana</p>';
        return;
    }
    
    // Escape HTML to prevent XSS issues
    grid.innerHTML = filteredProducts.map(p => {
        const name = (p.name || 'N/A').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        const price = formatCurrency(p.retailPrice || 0);
        const stock = p.currentStock || 0;
        const unit = p.unit || 'pcs';
        const productId = p.id || '';
        
        return `
        <div class="product-card" onclick="addToCart('${productId}')">
            <div class="name">${name}</div>
            <div class="price">${price}</div>
            <div class="stock">Stock: ${stock} ${unit}</div>
        </div>
        `;
    }).join('');
}

// =========================
// ADDITIONAL HELPERS
// =========================
async function viewCustomerStatement(customerId) {
    const result = await api(`/api/customers/${customerId}/statement`);
    if (!result.success) return;
    
    const data = result.data;
    const modalHtml = `
        <div class="modal fade" id="statementModal" tabindex="-1">
            <div class="modal-dialog modal-lg">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title">Statement - ${data.customer.name}</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">
                        <div class="row mb-4">
                            <div class="col-md-4">
                                <h6>Mteja</h6>
                                <p class="mb-0">${data.customer.name}</p>
                                <p class="text-muted">${data.customer.phone || ''}</p>
                            </div>
                            <div class="col-md-4">
                                <h6>Jumla ya Mauzo</h6>
                                <p class="mb-0 fs-5">${formatCurrency(data.summary.totalSales)}</p>
                            </div>
                            <div class="col-md-4">
                                <h6>Deni Baki</h6>
                                <p class="mb-0 fs-5 text-danger">${formatCurrency(data.summary.balance)}</p>
                            </div>
                        </div>
                        
                        <h6>Historia ya Mauzo</h6>
                        <table class="table table-sm">
                            <thead>
                                <tr>
                                    <th>Tarehe</th>
                                    <th>Risiti</th>
                                    <th>Jumla</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${data.sales.map(s => `
                                    <tr>
                                        <td>${formatDate(s.createdAt)}</td>
                                        <td>${s.receiptNumber}</td>
                                        <td>${formatCurrency(s.totalAmount)}</td>
                                    </tr>
                                `).join('') || '<tr><td colspan="3" class="text-muted">Hakuna mauzo</td></tr>'}
                            </tbody>
                        </table>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Funga</button>
                    </div>
                </div>
            </div>
        </div>
    `;
    
    // Remove existing modal if any
    const existingModal = document.getElementById('statementModal');
    if (existingModal) {
        existingModal.remove();
    }
    
    document.body.insertAdjacentHTML('beforeend', modalHtml);
    new bootstrap.Modal(document.getElementById('statementModal')).show();
}

async function viewSale(saleId) {
    const result = await api('/api/sales');
    if (!result.success) return;
    
    const sale = result.data.find(s => s.id === saleId);
    if (!sale) return;
    
    const modalHtml = `
        <div class="modal fade" id="saleDetailModal" tabindex="-1">
            <div class="modal-dialog">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title">Mauzo - ${sale.receiptNumber}</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">
                        <p><strong>Tarehe:</strong> ${formatDateTime(sale.createdAt)}</p>
                        <p><strong>Mteja:</strong> ${sale.customerName}</p>
                        <p><strong>Aina:</strong> ${sale.saleType === 'wholesale' ? 'Jumla' : 'Rejareja'}</p>
                        <p><strong>Malipo:</strong> ${sale.paymentMethod.toUpperCase()}</p>
                        
                        <h6 class="mt-3">Bidhaa</h6>
                        <table class="table table-sm">
                            <thead>
                                <tr>
                                    <th>Bidhaa</th>
                                    <th>Qty</th>
                                    <th>Bei</th>
                                    <th>Jumla</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${sale.items.map(item => `
                                    <tr>
                                        <td>${item.productName}</td>
                                        <td>${item.quantity}</td>
                                        <td>${formatCurrency(item.price)}</td>
                                        <td>${formatCurrency(item.total)}</td>
                                    </tr>
                                `).join('')}
                            </tbody>
                            <tfoot>
                                <tr>
                                    <td colspan="3" class="text-end"><strong>Subtotal:</strong></td>
                                    <td>${formatCurrency(sale.subtotal)}</td>
                                </tr>
                                ${sale.discount > 0 ? `
                                    <tr>
                                        <td colspan="3" class="text-end">Discount:</td>
                                        <td>-${formatCurrency(sale.discount)}</td>
                                    </tr>
                                ` : ''}
                                <tr>
                                    <td colspan="3" class="text-end"><strong>JUMLA:</strong></td>
                                    <td><strong>${formatCurrency(sale.totalAmount)}</strong></td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Funga</button>
                    </div>
                </div>
            </div>
        </div>
    `;
    
    const existingModal = document.getElementById('saleDetailModal');
    if (existingModal) {
        existingModal.remove();
    }
    
    document.body.insertAdjacentHTML('beforeend', modalHtml);
    new bootstrap.Modal(document.getElementById('saleDetailModal')).show();
}

function viewStockDetails(productId) {
    // Navigate to stock page with filter
    navigateTo('stock');
}

function showStockAdjustModal(productId) {
    const product = products.find(p => p.id === productId);
    if (!product) return;
    
    const modalHtml = `
        <div class="modal fade" id="stockAdjustModal" tabindex="-1">
            <div class="modal-dialog">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title">Sahihisha Stock - ${product.name}</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">
                        <p><strong>Stock ya Sasa:</strong> ${product.currentStock} ${product.unit}</p>
                        <div class="mb-3">
                            <label class="form-label">Stock Halisi</label>
                            <input type="number" class="form-control" id="adjustActualQty" value="${product.currentStock}">
                        </div>
                        <div class="mb-3">
                            <label class="form-label">Sababu</label>
                            <input type="text" class="form-control" id="adjustReason" placeholder="Mfano: Inventory count">
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Ghairi</button>
                        <button type="button" class="btn btn-primary" onclick="saveStockAdjustment('${productId}')">Hifadhi</button>
                    </div>
                </div>
            </div>
        </div>
    `;
    
    const existingModal = document.getElementById('stockAdjustModal');
    if (existingModal) {
        existingModal.remove();
    }
    
    document.body.insertAdjacentHTML('beforeend', modalHtml);
    new bootstrap.Modal(document.getElementById('stockAdjustModal')).show();
}

async function saveStockAdjustment(productId) {
    const actualQty = document.getElementById('adjustActualQty').value;
    const reason = document.getElementById('adjustReason').value;
    
    const result = await api('/api/stock/adjust', {
        method: 'POST',
        body: JSON.stringify({
            productId,
            actualQuantity: actualQty,
            reason
        })
    });
    
    if (result.success) {
        showToast('Stock imesahihishwa');
        bootstrap.Modal.getInstance(document.getElementById('stockAdjustModal')).hide();
        await loadStock();
        await loadProducts();
    } else {
        showToast(result.message, 'danger');
    }
}

// Password confirmation function
async function confirmDeleteAction() {
    const password = document.getElementById('passwordConfirmInput').value;
    if (!password) {
        showToast('Tafadhali ingiza nenosiri la admin', 'danger');
        return;
    }
    
    if (!pendingDeleteAction) {
        showToast('Hitilafu: hakuna kitendo cha kufuta', 'danger');
        return;
    }
    
    // Close modal
    const modal = bootstrap.Modal.getInstance(document.getElementById('passwordConfirmModal'));
    if (modal) modal.hide();
    
    // Execute the delete action
    await pendingDeleteAction.callback(password);
    
    // Clear pending action
    pendingDeleteAction = null;
}

// =========================
// PENDING ORDERS (CASHIER)
// =========================
let allPendingOrders = [];

async function loadPendingOrders() {
    const result = await api('/api/sales/pending');
    if (!result.success) return;
    
    const orders = result.data || [];
    allPendingOrders = [...orders];
    
    renderPendingOrdersTable();
}

function filterPendingOrdersTable() {
    const searchInput = document.getElementById('pendingOrdersSearchInput');
    if (!searchInput || !allPendingOrders) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        renderPendingOrdersTableWithData(allPendingOrders);
    } else {
        const filtered = allPendingOrders.filter(order => {
            const searchText = `${order.receiptNumber || ''} ${order.customerName || ''} ${order.receptionistName || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
        renderPendingOrdersTableWithData(filtered);
    }
}

function renderPendingOrdersTable() {
    renderPendingOrdersTableWithData(allPendingOrders);
}

function renderPendingOrdersTableWithData(orders) {
    const tbody = document.getElementById('pendingOrdersTableBody');
    if (!tbody) return;
    
    if (!orders || orders.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Hakuna agizo za kuthibitisha</td></tr>';
        return;
    }
    
    tbody.innerHTML = orders.map(order => `
        <tr>
            <td>${formatDateTime(order.createdAt)}</td>
            <td><strong>${order.receiptNumber}</strong></td>
            <td>${order.customerName || 'Walk-in Customer'}</td>
            <td><span class="badge bg-info">${order.saleType === 'wholesale' ? 'Jumla' : 'Rejareja'}</span></td>
            <td><strong>${formatCurrency(order.totalAmount)}</strong></td>
            <td>${order.receptionistName || 'N/A'}</td>
            <td>
                ${order.creditRequest ? '<span class="badge bg-warning me-2">Ombi la Mkopo</span>' : ''}
                <button class="btn btn-sm btn-success btn-icon" onclick="verifyOrder('${order.id}')" title="Thibitisha">
                    <i class="bi bi-check-circle"></i> Thibitisha
                </button>
                <button class="btn btn-sm btn-primary btn-icon" onclick="viewPendingOrder('${order.id}')" title="Angalia">
                    <i class="bi bi-eye"></i>
                </button>
            </td>
        </tr>
    `).join('');
}

async function verifyOrder(orderId) {
    const order = allPendingOrders.find(o => o.id === orderId);
    if (!order) return;
    
    // Show modal for payment confirmation
    document.getElementById('verifyOrderId').value = orderId;
    document.getElementById('verifyOrderReceipt').textContent = order.receiptNumber;
    document.getElementById('verifyOrderTotal').textContent = formatCurrency(order.totalAmount);
    document.getElementById('verifyPaymentMethod').value = order.paymentMethod || 'cash';
    
    // Show credit request status
    const creditRequestAlert = document.getElementById('verifyCreditRequestAlert');
    if (creditRequestAlert) {
        if (order.creditRequest) {
            creditRequestAlert.style.display = 'block';
            creditRequestAlert.innerHTML = `
                <i class="bi bi-info-circle me-2"></i>
                <strong>Ombi la Mkopo:</strong> Reception amewasilisha agizo hili kama ombi la mkopo. 
                Mteja anataka mkopo. Tafadhali thibitisha na uweke kama mkopo.
            `;
            // Pre-check credit if it's a credit request
            document.getElementById('verifyIsCredit').checked = true;
        } else {
            creditRequestAlert.style.display = 'none';
            document.getElementById('verifyIsCredit').checked = false;
        }
    } else {
        document.getElementById('verifyIsCredit').checked = false;
    }
    
    new bootstrap.Modal(document.getElementById('verifyOrderModal')).show();
}

async function confirmVerifyOrder() {
    const orderId = document.getElementById('verifyOrderId').value;
    const paymentMethod = document.getElementById('verifyPaymentMethod').value;
    const isCredit = document.getElementById('verifyIsCredit').checked;
    const customerId = allPendingOrders.find(o => o.id === orderId)?.customerId;
    
    if (isCredit && !customerId) {
        showToast('Agizo hili halina mteja. Hakuna mauzo ya mkopo bila mteja.', 'danger');
        return;
    }
    
    const result = await api(`/api/sales/${orderId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ paymentMethod, isCredit })
    });
    
    if (result.success) {
        showToast(result.message);
        bootstrap.Modal.getInstance(document.getElementById('verifyOrderModal')).hide();
        await loadPendingOrders();
    } else {
        showToast(result.message, 'danger');
    }
}

function viewPendingOrder(orderId) {
    const order = allPendingOrders.find(o => o.id === orderId);
    if (!order) {
        console.error('Order not found:', orderId);
        showToast('Agizo halijapatikana', 'danger');
        return;
    }
    
    try {
        // Populate modal
        const receiptEl = document.getElementById('viewPendingOrderReceipt');
        const dateEl = document.getElementById('viewPendingOrderDate');
        const customerEl = document.getElementById('viewPendingOrderCustomer');
        const typeEl = document.getElementById('viewPendingOrderType');
        const totalHeaderEl = document.getElementById('viewPendingOrderTotalHeader');
        const subtotalEl = document.getElementById('viewPendingOrderSubtotal');
        const discountEl = document.getElementById('viewPendingOrderDiscount');
        const totalEl = document.getElementById('viewPendingOrderTotal');
        const itemsList = document.getElementById('viewPendingOrderItems');
        
        if (!receiptEl || !dateEl || !customerEl || !typeEl || !totalHeaderEl || 
            !subtotalEl || !discountEl || !totalEl || !itemsList) {
            console.error('Modal elements not found');
            showToast('Hitilafu katika kuonyesha agizo', 'danger');
            return;
        }
        
        receiptEl.textContent = order.receiptNumber || 'N/A';
        dateEl.textContent = formatDateTime(order.createdAt);
        customerEl.textContent = order.customerName || 'Walk-in Customer';
        typeEl.textContent = order.saleType === 'wholesale' ? 'Jumla' : 'Rejareja';
        totalHeaderEl.textContent = formatCurrency(order.totalAmount || 0);
        subtotalEl.textContent = formatCurrency(order.subtotal || order.totalAmount || 0);
        discountEl.textContent = formatCurrency(order.discount || 0);
        totalEl.textContent = formatCurrency(order.totalAmount || 0);
        
        // Show credit request status
        const creditRequestBadge = document.getElementById('viewPendingOrderCreditRequest');
        if (creditRequestBadge) {
            if (order.creditRequest) {
                creditRequestBadge.style.display = 'inline-block';
                creditRequestBadge.textContent = 'Ombi la Mkopo';
            } else {
                creditRequestBadge.style.display = 'none';
            }
        }
        
        if (order.items && Array.isArray(order.items) && order.items.length > 0) {
            itemsList.innerHTML = order.items.map(item => `
                <tr>
                    <td>${item.productName || 'N/A'}</td>
                    <td>${item.quantity || 0}</td>
                    <td>${formatCurrency(item.price || 0)}</td>
                    <td>${formatCurrency(item.total || (item.price * item.quantity) || 0)}</td>
                </tr>
            `).join('');
        } else {
            itemsList.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Hakuna bidhaa</td></tr>';
        }
        
        const modalElement = document.getElementById('viewPendingOrderModal');
        if (modalElement) {
            const modal = new bootstrap.Modal(modalElement);
            modal.show();
        } else {
            console.error('Modal element not found');
            showToast('Hitilafu katika kuonyesha agizo', 'danger');
        }
    } catch (error) {
        console.error('Error viewing pending order:', error);
        showToast('Hitilafu katika kuonyesha agizo: ' + error.message, 'danger');
    }
}

// =========================
// ONGOING ORDERS (All roles except store_viewer)
// =========================
let allOngoingOrders = [];

async function loadOngoingOrders() {
    const result = await api('/api/sales/ongoing');
    if (!result.success) {
        showToast(result.message || 'Hitilafu katika kupakia agizo', 'danger');
        return;
    }
    
    const orders = result.data || [];
    allOngoingOrders = [...orders];
    
    renderOngoingOrdersTable();
}

function filterOngoingOrdersTable() {
    const searchInput = document.getElementById('ongoingOrdersSearchInput');
    if (!searchInput || !allOngoingOrders) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        renderOngoingOrdersTableWithData(allOngoingOrders);
    } else {
        const filtered = allOngoingOrders.filter(order => {
            const searchText = `${order.receiptNumber || ''} ${order.customerName || ''} ${order.receptionistName || ''} ${order.cashierName || ''} ${order.status || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
        renderOngoingOrdersTableWithData(filtered);
    }
}

function renderOngoingOrdersTable() {
    renderOngoingOrdersTableWithData(allOngoingOrders);
}

function renderOngoingOrdersTableWithData(orders) {
    const tbody = document.getElementById('ongoingOrdersTableBody');
    if (!tbody) return;
    
    if (!orders || orders.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Hakuna agizo za endelea</td></tr>';
        return;
    }
    
    function getStatusBadge(status) {
        switch(status) {
            case 'pending_verification':
                return '<span class="badge bg-warning">Inasubiri Uthibitisho</span>';
            case 'verified':
                return '<span class="badge bg-info">Imethibitishwa</span>';
            case 'completed':
                return '<span class="badge bg-success">Imekamilika</span>';
            default:
                return `<span class="badge bg-secondary">${status || 'N/A'}</span>`;
        }
    }
    
    tbody.innerHTML = orders.map(order => `
        <tr>
            <td>${formatDateTime(order.verifiedAt || order.createdAt)}</td>
            <td><strong>${order.receiptNumber}</strong></td>
            <td>${order.customerName || 'Walk-in Customer'}</td>
            <td><span class="badge bg-info">${order.saleType === 'wholesale' ? 'Jumla' : 'Rejareja'}</span></td>
            <td>${getStatusBadge(order.status)}</td>
            <td><strong>${formatCurrency(order.totalAmount)}</strong></td>
            <td>${order.receptionistName || 'N/A'}</td>
            <td>${order.cashierName || '-'}</td>
            <td>
                <button class="btn btn-sm btn-primary btn-icon" onclick="viewOngoingOrder('${order.id}')" title="Angalia">
                    <i class="bi bi-eye"></i>
                </button>
            </td>
        </tr>
    `).join('');
}

function viewOngoingOrder(orderId) {
    const order = allOngoingOrders.find(o => o.id === orderId);
    if (!order) {
        console.error('Order not found:', orderId);
        showToast('Agizo halijapatikana', 'danger');
        return;
    }
    
    try {
        const modalHtml = `
            <div class="modal fade" id="ongoingOrderDetailModal" tabindex="-1">
                <div class="modal-dialog modal-lg">
                    <div class="modal-content">
                        <div class="modal-header">
                            <h5 class="modal-title">Maelezo ya Agizo - ${order.receiptNumber || 'N/A'}</h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                        <div class="modal-body">
                            <div class="row mb-3">
                                <div class="col-md-6">
                                    <strong>Namba ya Risiti:</strong> ${order.receiptNumber || 'N/A'}<br>
                                    <strong>Tarehe:</strong> ${formatDateTime(order.verifiedAt || order.createdAt)}<br>
                                    <strong>Mteja:</strong> ${order.customerName || 'Walk-in Customer'}
                                </div>
                                <div class="col-md-6">
                                    <strong>Aina:</strong> ${order.saleType === 'wholesale' ? 'Jumla' : 'Rejareja'}<br>
                                    <strong>Hali:</strong> ${
                                        order.status === 'pending_verification' ? '<span class="badge bg-warning">Inasubiri Uthibitisho</span>' :
                                        order.status === 'verified' ? '<span class="badge bg-info">Imethibitishwa</span>' :
                                        order.status === 'completed' ? '<span class="badge bg-success">Imekamilika</span>' :
                                        '<span class="badge bg-secondary">' + (order.status || 'N/A') + '</span>'
                                    }<br>
                                    <strong>Njia ya Malipo:</strong> ${order.paymentMethod ? order.paymentMethod.toUpperCase() : 'Bado haijathibitishwa'}<br>
                                    ${order.receptionistName ? '<strong>Reception:</strong> ' + order.receptionistName + '<br>' : ''}
                                    ${order.cashierName ? '<strong>Cashier:</strong> ' + order.cashierName + '<br>' : ''}
                                </div>
                            </div>
                            ${order.creditRequest ? '<div class="alert alert-warning"><i class="bi bi-exclamation-triangle me-2"></i><strong>Ombi la Mkopo:</strong> Mteja ameomba mkopo</div>' : ''}
                            <h6 class="mt-3">Bidhaa</h6>
                            <table class="table table-sm">
                                <thead>
                                    <tr>
                                        <th>Bidhaa</th>
                                        <th>Idadi</th>
                                        <th>Bei</th>
                                        <th>Jumla</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${order.items && Array.isArray(order.items) && order.items.length > 0 ? 
                                        order.items.map(item => `
                                            <tr>
                                                <td>${item.productName || 'N/A'}</td>
                                                <td>${item.quantity || 0}</td>
                                                <td>${formatCurrency(item.price || 0)}</td>
                                                <td>${formatCurrency(item.total || (item.price * item.quantity) || 0)}</td>
                                            </tr>
                                        `).join('') :
                                        '<tr><td colspan="4" class="text-center text-muted">Hakuna bidhaa</td></tr>'
                                    }
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <td colspan="3" class="text-end"><strong>Jumla:</strong></td>
                                        <td>${formatCurrency(order.subtotal || order.totalAmount || 0)}</td>
                                    </tr>
                                    ${order.discount > 0 ? `
                                        <tr>
                                            <td colspan="3" class="text-end">Punguzo:</td>
                                            <td>-${formatCurrency(order.discount)}</td>
                                        </tr>
                                    ` : ''}
                                    <tr>
                                        <td colspan="3" class="text-end"><strong>Jumla ya Mwisho:</strong></td>
                                        <td><strong>${formatCurrency(order.totalAmount || 0)}</strong></td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Funga</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        // Remove existing modal if any
        const existingModal = document.getElementById('ongoingOrderDetailModal');
        if (existingModal) {
            const existingModalInstance = bootstrap.Modal.getInstance(existingModal);
            if (existingModalInstance) {
                existingModalInstance.dispose();
            }
            existingModal.remove();
        }
        
        // Add modal to DOM
        document.body.insertAdjacentHTML('beforeend', modalHtml);
        
        // Get modal element and ensure it's in DOM
        const modalElement = document.getElementById('ongoingOrderDetailModal');
        if (!modalElement) {
            showToast('Hitilafu katika kuunda modal', 'danger');
            return;
        }
        
        // Remove any aria-hidden attribute that might be set incorrectly
        modalElement.removeAttribute('aria-hidden');
        
        // Initialize and show modal
        const modal = new bootstrap.Modal(modalElement, {
            backdrop: true,
            keyboard: true,
            focus: true
        });
        
        // Show modal after a brief delay to ensure DOM is ready
        setTimeout(() => {
            modal.show();
        }, 10);
        
        // Clean up modal on hide
        modalElement.addEventListener('hidden.bs.modal', function() {
            const instance = bootstrap.Modal.getInstance(this);
            if (instance) {
                instance.dispose();
            }
            this.remove();
        }, { once: true });
    } catch (error) {
        console.error('Error viewing ongoing order:', error);
        showToast('Hitilafu katika kuonyesha agizo: ' + error.message, 'danger');
    }
}

// =========================
// STORE ORDERS (STORE VIEWER)
// =========================
let allStoreOrders = [];

async function loadStoreOrders() {
    const result = await api('/api/sales/verified');
    if (!result.success) return;
    
    const orders = result.data || [];
    allStoreOrders = [...orders];
    
    renderStoreOrdersTable();
}

function filterStoreOrdersTable() {
    const searchInput = document.getElementById('storeOrdersSearchInput');
    if (!searchInput || !allStoreOrders) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    if (searchTerm === '') {
        renderStoreOrdersTableWithData(allStoreOrders);
    } else {
        const filtered = allStoreOrders.filter(order => {
            const searchText = `${order.receiptNumber || ''} ${order.customerName || ''} ${order.cashierName || ''}`.toLowerCase();
            return searchText.includes(searchTerm);
        });
        renderStoreOrdersTableWithData(filtered);
    }
}

function renderStoreOrdersTable() {
    renderStoreOrdersTableWithData(allStoreOrders);
}

function renderStoreOrdersTableWithData(orders) {
    const tbody = document.getElementById('storeOrdersTableBody');
    if (!tbody) return;
    
    if (!orders || orders.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Hakuna agizo za stoo</td></tr>';
        return;
    }
    
    tbody.innerHTML = orders.map(order => `
        <tr>
            <td>${formatDateTime(order.verifiedAt || order.createdAt)}</td>
            <td><strong>${order.receiptNumber}</strong></td>
            <td>${order.customerName || 'Walk-in Customer'}</td>
            <td><span class="badge bg-info">${order.saleType === 'wholesale' ? 'Jumla' : 'Rejareja'}</span></td>
            <td><strong>${formatCurrency(order.totalAmount)}</strong></td>
            <td>${order.cashierName || 'N/A'}</td>
            <td>
                <button class="btn btn-sm btn-success btn-icon" onclick="completeStoreOrder('${order.id}')" title="Kamilisha">
                    <i class="bi bi-check-circle"></i> Kamilisha
                </button>
                <button class="btn btn-sm btn-primary btn-icon" onclick="viewStoreOrder('${order.id}')" title="Angalia">
                    <i class="bi bi-eye"></i>
                </button>
            </td>
        </tr>
    `).join('');
}

async function completeStoreOrder(orderId) {
    if (!confirm('Una uhakika mteja amepokea bidhaa zote na unaweza kukamilisha agizo hili?')) {
        return;
    }
    
    const result = await api(`/api/sales/${orderId}/complete`, {
        method: 'POST'
    });
    
    if (result.success) {
        showToast(result.message);
        await loadStoreOrders();
    } else {
        showToast(result.message, 'danger');
    }
}

function viewStoreOrder(orderId) {
    const order = allStoreOrders.find(o => o.id === orderId);
    if (!order) {
        console.error('Order not found:', orderId);
        showToast('Agizo halijapatikana', 'danger');
        return;
    }
    
    try {
        // Populate modal
        const receiptEl = document.getElementById('viewStoreOrderReceipt');
        const dateEl = document.getElementById('viewStoreOrderDate');
        const customerEl = document.getElementById('viewStoreOrderCustomer');
        const typeEl = document.getElementById('viewStoreOrderType');
        const paymentMethodEl = document.getElementById('viewStoreOrderPaymentMethod');
        const totalHeaderEl = document.getElementById('viewStoreOrderTotalHeader');
        const subtotalEl = document.getElementById('viewStoreOrderSubtotal');
        const discountEl = document.getElementById('viewStoreOrderDiscount');
        const totalEl = document.getElementById('viewStoreOrderTotal');
        const itemsList = document.getElementById('viewStoreOrderItems');
        
        if (!receiptEl || !dateEl || !customerEl || !typeEl || !paymentMethodEl || 
            !totalHeaderEl || !subtotalEl || !discountEl || !totalEl || !itemsList) {
            console.error('Modal elements not found');
            showToast('Hitilafu katika kuonyesha agizo', 'danger');
            return;
        }
        
        receiptEl.textContent = order.receiptNumber || 'N/A';
        dateEl.textContent = formatDateTime(order.verifiedAt || order.createdAt);
        customerEl.textContent = order.customerName || 'Walk-in Customer';
        typeEl.textContent = order.saleType === 'wholesale' ? 'Jumla' : 'Rejareja';
        paymentMethodEl.textContent = order.paymentMethod ? order.paymentMethod.toUpperCase() : 'CASH';
        totalHeaderEl.textContent = formatCurrency(order.totalAmount || 0);
        subtotalEl.textContent = formatCurrency(order.subtotal || order.totalAmount || 0);
        discountEl.textContent = formatCurrency(order.discount || 0);
        totalEl.textContent = formatCurrency(order.totalAmount || 0);
        
        if (order.items && Array.isArray(order.items) && order.items.length > 0) {
            itemsList.innerHTML = order.items.map(item => `
                <tr>
                    <td>${item.productName || 'N/A'}</td>
                    <td>${item.quantity || 0}</td>
                    <td>${formatCurrency(item.price || 0)}</td>
                    <td>${formatCurrency(item.total || (item.price * item.quantity) || 0)}</td>
                </tr>
            `).join('');
        } else {
            itemsList.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Hakuna bidhaa</td></tr>';
        }
        
        const modalElement = document.getElementById('viewStoreOrderModal');
        if (modalElement) {
            const modal = new bootstrap.Modal(modalElement);
            modal.show();
        } else {
            console.error('Modal element not found');
            showToast('Hitilafu katika kuonyesha agizo', 'danger');
        }
    } catch (error) {
        console.error('Error viewing store order:', error);
        showToast('Hitilafu katika kuonyesha agizo: ' + error.message, 'danger');
    }
}

// =========================
// ROLE-SPECIFIC DOCUMENTATION
// =========================
async function loadRoleSpecificGuide() {
    const contentDiv = document.getElementById('roleGuideContent');
    if (!contentDiv || !currentUser) return;
    
    const role = currentUser.role;
    let guideHTML = '';
    
    switch(role) {
        case 'admin':
            guideHTML = `
                <div class="alert alert-info">
                    <i class="bi bi-info-circle me-2"></i>
                    <strong>Msimamizi Mkuu</strong> - Unaweza kupata mwongozo kamili kwenye <a href="/docs">Mwongozo</a>.
                </div>
                <h5>📋 Haki Zako:</h5>
                <ul>
                    <li>Kusimamia watumiaji wote na kuongeza watumiaji wapya</li>
                    <li>Kusimamia bidhaa, kategoria, na stoo</li>
                    <li>Kufanya mauzo kamili na kuthibitisha agizo</li>
                    <li>Kutengeneza manunuzi na kusimamia wasambazaji</li>
                    <li>Kuona ripoti zote na kusimamia mipangilio</li>
                </ul>
            `;
            break;
            
        case 'cashier_2':
        case 'cashier':
            guideHTML = `
                <h4 class="text-primary mb-4"><i class="bi bi-cash-stack me-2"></i>Mwongozo kwa ${role === 'cashier_2' ? 'Karani 2' : 'Cashier'}</h4>
                
                <h5>🛒 1. Kufanya Mauzo (Point of Sale):</h5>
                <ol>
                    <li>Nenda <strong>Point of Sale</strong></li>
                    <li>Bonyeza bidhaa kuiongeza kwenye kikapu</li>
                    <li>Tumia <strong>+</strong> / <strong>-</strong> au andika idadi moja kwa moja</li>
                    <li>Chagua aina ya mauzo (Rejareja au Jumla)</li>
                    <li>Chagua mteja au acha "Walk-in Customer"</li>
                    <li>Chagua njia ya malipo (Cash, M-Pesa, Bank, Card)</li>
                    <li>Kama ni mkopo, weka ✓ kwenye "Mauzo ya Mkopo"</li>
                    <li>Bonyeza <strong>Maliza Mauzo</strong></li>
                </ol>
                
                <h5 class="mt-4">✅ 2. Kuthibitisha Agizo za Reception:</h5>
                <ol>
                    <li>Nenda <strong>Agizo za Kuthibitisha</strong></li>
                    <li>Unaona orodha ya agizo zote zilizowasilishwa na Reception</li>
                    <li>Tumia search kutafuta agizo maalum</li>
                    <li><strong>Angalia badges:</strong> Agizo zilizo na <span class="badge bg-warning">Ombi la Mkopo</span> zinaonyesha kuwa mteja anataka mkopo</li>
                    <li>Bonyeza <strong>Angalia</strong> <i class="bi bi-eye"></i> kuona maelezo kamili ya agizo</li>
                    <li>Bonyeza <strong>Thibitisha</strong> <i class="bi bi-check-circle"></i></li>
                    <li><strong>Kwa Agizo za Ombi la Mkopo:</strong>
                        <ul>
                            <li>Utauona alert box yenye ujumbe: "Ombi la Mkopo: Reception amewasilisha agizo hili kama ombi la mkopo. Mteja anataka mkopo."</li>
                            <li>Checkbox ya "Mauzo ya Mkopo" itakuwa tayari imewekwa ✓</li>
                            <li>Unaweza kukubali (acha ✓) au kukataa (ondoa ✓) kulingana na sera yako</li>
                            <li>Kama unakubali, agizo litakuwa mkopo na mteja atadaiwa</li>
                            <li>Kama unakataa, weka njia ya malipo ya cash na agizo litakamilika na malipo</li>
                        </ul>
                    </li>
                    <li>Chagua njia ya malipo (Cash, M-Pesa, Bank, Card)</li>
                    <li>Kama ni mkopo, weka ✓ kwenye "Mauzo ya Mkopo"</li>
                    <li>Bonyeza <strong>Thibitisha na Kamilisha</strong></li>
                    <li>Stock itapunguzwa na agizo litaonekana kwa Store Viewer</li>
                </ol>
                
                <h5 class="mt-4">📊 3. Kuona Historia ya Mauzo:</h5>
                <ol>
                    <li>Nenda <strong>Mauzo</strong></li>
                    <li>Tumia filter ya tarehe au search</li>
                    <li>Bonyeza <i class="bi bi-eye"></i> kuona maelezo</li>
                    <li>Bonyeza <i class="bi bi-printer"></i> kuchapisha risiti</li>
                </ol>
                
                <h5 class="mt-4">💳 4. Kusimamia Madeni:</h5>
                <ol>
                    <li>Nenda <strong>Madeni</strong></li>
                    <li>Unaona orodha ya wateja wanaodaiwa</li>
                    <li>Bonyeza <i class="bi bi-cash"></i> kupokea malipo</li>
                    <li>Weka kiasi na chagua njia ya malipo</li>
                </ol>
            `;
            if (role === 'cashier_2') {
                guideHTML += `
                <h5 class="mt-4">💸 5. Matumizi:</h5>
                <ol>
                    <li>Nenda <strong>Matumizi</strong></li>
                    <li>Andika matumizi ya siku (kiasi, kategoria, maelezo)</li>
                    <li>Matumizi haya yanaonekana kwenye dashboard ya Super Admin kama sehemu ya <strong>Faida hali</strong> (Faida − Matumizi)</li>
                </ol>`;
            }
            break;
            
        case 'reception':
            guideHTML = `
                <h4 class="text-primary mb-4"><i class="bi bi-person-badge me-2"></i>Mwongozo kwa Reception</h4>
                
                <div class="alert alert-info">
                    <i class="bi bi-info-circle me-2"></i>
                    <strong>Kazi Yako:</strong> Kujaza agizo tu na kuwasilisha kwa Cashier kwa uthibitisho.
                </div>
                
                <h5>🛒 Kufanya Agizo:</h5>
                <ol>
                    <li>Nenda <strong>Point of Sale</strong></li>
                    <li>Bonyeza bidhaa kuiongeza kwenye kikapu</li>
                    <li>Tumia <strong>+</strong> / <strong>-</strong> au andika idadi moja kwa moja</li>
                    <li>Chagua aina ya mauzo (Rejareja au Jumla)</li>
                    <li>Chagua mteja au acha "Walk-in Customer"</li>
                    <li>Weka discount kama ipo</li>
                    <li><strong>Ombi la Mkopo:</strong> Kama mteja anataka mkopo:
                        <ul>
                            <li>Weka ✓ kwenye <strong>"Ombi la Mkopo (mteja anataka mkopo)"</strong></li>
                            <li><strong>Lazima uchague mteja</strong> - hauwezi kuweka ombi la mkopo bila mteja</li>
                            <li>Agizo litakuwa na badge ya <span class="badge bg-warning">Ombi la Mkopo</span></li>
                            <li>Cashier ataona agizo kama ombi la mkopo na atathibitisha au kukataa</li>
                        </ul>
                    </li>
                    <li>Bonyeza <strong>Wasilisha Agizo</strong> (sio "Maliza Mauzo")</li>
                </ol>
                
                <div class="alert alert-warning mt-3">
                    <i class="bi bi-exclamation-triangle me-2"></i>
                    <strong>Muhimu:</strong>
                    <ul class="mb-0 mt-2">
                        <li>Stock <strong>HAITAPUNGUKA</strong> mpaka Cashier athibitishe agizo</li>
                        <li>Agizo litakuwa na status "pending_verification"</li>
                        <li>Kama umeweka "Ombi la Mkopo", Cashier ataona alert na atathibitisha au kukataa</li>
                        <li>Cashier atathibitisha, aweke njia ya malipo, na kukamilisha malipo</li>
                        <li>Baada ya kuthibitishwa, agizo litaonekana kwa Store Viewer</li>
                    </ul>
                </div>
            `;
            break;
            
        case 'store_viewer':
            guideHTML = `
                <h4 class="text-primary mb-4"><i class="bi bi-box-arrow-right me-2"></i>Mwongozo kwa Store Viewer</h4>
                
                <div class="alert alert-info">
                    <i class="bi bi-info-circle me-2"></i>
                    <strong>Kazi Yako:</strong> Kuona agizo zilizothibitishwa na Cashier, kupanga bidhaa, na kumtoa mteja.
                </div>
                
                <h5>📦 Kukamilisha Agizo:</h5>
                <ol>
                    <li>Nenda <strong>Agizo za Stoo</strong></li>
                    <li>Unaona orodha ya agizo zote zilizothibitishwa na Cashier</li>
                    <li>Tumia search kutafuta agizo maalum</li>
                    <li>Bonyeza <strong>Angalia</strong> <i class="bi bi-eye"></i> kuona maelezo kamili ya agizo</li>
                    <li>Panga bidhaa kulingana na agizo</li>
                    <li>Mpa mteja bidhaa zake</li>
                    <li>Bonyeza <strong>Kamilisha</strong> <i class="bi bi-check-circle"></i></li>
                    <li>Thibitisha kuwa mteja amepokea bidhaa zote</li>
                    <li>Agizo litakuwa "completed" na mteja anaweza kuondoka</li>
                </ol>
                
                <div class="alert alert-warning mt-3">
                    <i class="bi bi-exclamation-triangle me-2"></i>
                    <strong>Kumbuka:</strong>
                    <ul class="mb-0 mt-2">
                        <li>Unaweza kuona tu agizo zilizothibitishwa na Cashier</li>
                        <li>Hauwezi kuona agizo zisizothibitishwa</li>
                        <li>Hauwezi kufanya mauzo au kubadilisha bidhaa</li>
                    </ul>
                </div>
            `;
            break;
            
        case 'storekeeper':
            guideHTML = `
                <h4 class="text-primary mb-4"><i class="bi bi-boxes me-2"></i>Mwongozo kwa Storekeeper</h4>
                
                <h5>📦 1. Kusimamia Bidhaa:</h5>
                <ol>
                    <li>Nenda <strong>Bidhaa</strong></li>
                    <li>Bonyeza <strong>Ongeza Bidhaa</strong> kuongeza bidhaa mpya</li>
                    <li>Jaza maelezo yote (jina, kategoria, bei, nk)</li>
                    <li>Tumia search kutafuta bidhaa</li>
                </ol>
                
                <h5 class="mt-4">📥 2. Stock In (Kupokea Mzigo):</h5>
                <ol>
                    <li>Nenda <strong>Stoo</strong></li>
                    <li>Bonyeza <strong>Stock In</strong></li>
                    <li>Chagua bidhaa (tumia search)</li>
                    <li>Weka idadi, bei ya ununuzi, batch number</li>
                    <li>Weka tarehe ya expiry (kama ina expiry)</li>
                </ol>
                
                <h5 class="mt-4">🛒 3. Manunuzi:</h5>
                <ol>
                    <li>Nenda <strong>Manunuzi</strong></li>
                    <li>Bonyeza <strong>Purchase Order</strong></li>
                    <li>Chagua msambazaji</li>
                    <li>Ongeza bidhaa na kiasi</li>
                    <li>Chagua aina ya malipo (Cash au Mkopo)</li>
                    <li>Weka njia ya malipo</li>
                    <li>Hifadhi</li>
                </ol>
                
                <h5 class="mt-4">👥 4. Wasambazaji:</h5>
                <ol>
                    <li>Nenda <strong>Wasambazaji</strong></li>
                    <li>Ongeza msambazaji mpya</li>
                    <li>Simamia madeni ya wasambazaji</li>
                    <li>Rekodi malipo ya madeni</li>
                </ol>
            `;
            break;
            
        default:
            guideHTML = `
                <div class="alert alert-warning">
                    <i class="bi bi-exclamation-triangle me-2"></i>
                    Hakuna mwongozo maalum kwa role yako. Tafadhali wasiliana na msimamizi.
                </div>
            `;
    }
    
    contentDiv.innerHTML = guideHTML;
}

// Allow Enter key in password input
document.addEventListener('DOMContentLoaded', function() {
    const passwordInput = document.getElementById('passwordConfirmInput');
    if (passwordInput) {
        passwordInput.addEventListener('keypress', function(e) {
            if (e.key === 'Enter') {
                confirmDeleteAction();
            }
        });
    }
});

// Initialize app when DOM is loaded
document.addEventListener('DOMContentLoaded', initApp);

