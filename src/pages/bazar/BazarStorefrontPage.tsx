import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Eye,
  Heart,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingCart,
  Store,
  Trash2,
} from 'lucide-react';
import { bazarPackLabel, deriveBazarAvailableQty, getBazarSettingsForOrg } from '../../domain/bazarEngine';
import type { BazarOrder, BazarProduct } from '../../domain/bazarTypes';
import { formatCurrency } from '../../domain/money';
import { useApp } from '../../services/appContext';
import { createBazarOrder } from '../../services/bazarService';
import {
  AccessRestricted,
  Badge,
  Button,
  Card,
  FormField,
  Modal,
  PageHeader,
  inputCls,
} from '../../components/ui';

export const BazarStorefrontPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { db, currentOrg, currentUser, currentMembership, session, can, mutateDb, notify, language } = useApp();

  const orgId = currentOrg?.id || '';
  const bazar = db.bazar;
  const settings = useMemo(() => getBazarSettingsForOrg(bazar, orgId), [bazar, orgId]);

  const roleCodes = currentMembership?.roleCodes || [];
  const defaultBuyerType: BazarOrder['buyerType'] =
    roleCodes.includes('bazar_cluster_rep') || roleCodes.includes('cluster_admin')
      ? 'cluster'
      : roleCodes.includes('bazar_shg_rep') || roleCodes.includes('shg_admin') || roleCodes.includes('secretary')
        ? 'shg'
        : 'individual_member';

  const [buyerType, setBuyerType] = useState<BazarOrder['buyerType']>(defaultBuyerType);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [sellerFilter, setSellerFilter] = useState('');
  const [shgFilter, setShgFilter] = useState('');
  const [clusterFilter, setClusterFilter] = useState('');
  const [maxPriceRs, setMaxPriceRs] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'price_asc' | 'price_desc' | 'stock'>('name');
  const [wishlist, setWishlist] = useState<string[]>(bazar?.wishlistProductIds || []);
  const [wishlistOnly, setWishlistOnly] = useState(false);

  const [cart, setCart] = useState<Array<{ productId: string; quantity: number }>>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [detailProduct, setDetailProduct] = useState<BazarProduct | null>(null);

  const [deliveryDate, setDeliveryDate] = useState('2027-01-05');
  const [deliveryAddress, setDeliveryAddress] = useState(currentOrg?.address || 'SHG Collection Center');
  const [paymentMode, setPaymentMode] = useState<BazarOrder['paymentMode']>('bank');
  const [isBulkOrder, setIsBulkOrder] = useState(defaultBuyerType !== 'individual_member');

  const canView = can('bazar_storefront', 'view').allowed;
  const canOrder = can('bazar_storefront', 'create').allowed;
  const canSeeBulkSHG =
    can('bazar_demands', 'create').allowed ||
    can('bazar_admin', 'view').allowed ||
    roleCodes.some((r) => ['shg_admin', 'bazar_shg_rep', 'secretary', 'accountant'].includes(r));
  const canSeeBulkCluster =
    can('bazar_admin', 'view').allowed ||
    roleCodes.some((r) => ['cluster_admin', 'bazar_cluster_rep', 'org_admin'].includes(r));

  // Wholesale only for eligible SHG/cluster buyers; ticking "bulk" as an
  // individual member keeps the retail rate.
  const showWholesale =
    settings.allowWholesaleForShgAndCluster && (buyerType === 'shg' || buyerType === 'cluster');
  const stockOf = (p: BazarProduct) => deriveBazarAvailableQty(p, bazar?.stockMovements || []);

  const sellers = (bazar?.sellers || []).filter(
    (s) => s.organizationId === orgId && s.approvalStatus === 'approved' && s.active
  );
  const approvedSellerIds = new Set(sellers.map((s) => s.id));
  const categories = (bazar?.categories || []).filter((c) => c.organizationId === orgId && c.active);
  const clusters = db.clusters.filter((c) => c.organizationId === orgId);
  const shgs = db.shgs.filter((s) => s.organizationId === orgId);

  const getApplicablePrice = (p: BazarProduct) =>
    showWholesale ? p.wholesaleRatePaise : p.retailRatePaise;

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const maxPaise = maxPriceRs ? Math.round(Number(maxPriceRs) * 100) : null;
    const list = (bazar?.products || []).filter((p) => {
      if (p.organizationId !== orgId) return false;
      if (p.approvalStatus !== 'approved' || !p.active) return false;
      if (!approvedSellerIds.has(p.sellerId)) return false;
      if (categoryId && p.categoryId !== categoryId) return false;
      if (sellerFilter && p.sellerId !== sellerFilter) return false;
      if (shgFilter && p.sellerShgId !== shgFilter) return false;
      if (clusterFilter && p.sellerClusterId !== clusterFilter) return false;
      if (wishlistOnly && !wishlist.includes(p.id)) return false;
      if (maxPaise !== null && !Number.isNaN(maxPaise) && getApplicablePrice(p) > maxPaise) return false;
      if (q) {
        const seller = sellers.find((s) => s.id === p.sellerId);
        const hay = `${p.nameEn} ${p.nameMr} ${p.itemCode} ${p.description} ${seller?.shopNameEn || ''} ${seller?.shgNameEn || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return getApplicablePrice(a) - getApplicablePrice(b);
      if (sortBy === 'price_desc') return getApplicablePrice(b) - getApplicablePrice(a);
      if (sortBy === 'stock') return stockOf(b) - stockOf(a);
      return a.nameEn.localeCompare(b.nameEn);
    });
  }, [bazar, orgId, search, categoryId, sellerFilter, shgFilter, clusterFilter, maxPriceRs, sortBy, wishlist, wishlistOnly, showWholesale]);

  if (!canView) {
    return <AccessRestricted reason="You do not have permission to access the Bazar Storefront." />;
  }

  const addToCart = (p: BazarProduct) => {
    if (stockOf(p) <= 0) {
      notify('error', `${p.nameEn} is currently out of stock.`);
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.productId === p.id);
      if (existing) {
        if (existing.quantity + 1 > stockOf(p)) {
          notify('error', `Maximum available stock is ${stockOf(p)} × ${bazarPackLabel(p.weight, p.unit)}.`);
          return prev;
        }
        return prev.map((c) => (c.productId === p.id ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [...prev, { productId: p.id, quantity: 1 }];
    });
    notify('success', `Added ${language === 'mr' ? p.nameMr : p.nameEn} to cart.`);
  };

  const updateCartQty = (productId: string, nextQty: number) => {
    const p = bazar?.products.find((pr) => pr.id === productId);
    if (!p) return;
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.productId !== productId));
      return;
    }
    if (!Number.isFinite(nextQty)) {
      notify('error', 'Quantity must be a valid number.');
      return;
    }
    if (nextQty > stockOf(p)) {
      notify('error', `Cannot exceed available stock (${stockOf(p)} × ${bazarPackLabel(p.weight, p.unit)}).`);
      return;
    }
    setCart((prev) => prev.map((c) => (c.productId === productId ? { ...c, quantity: nextQty } : c)));
  };

  const toggleWishlist = (productId: string) => {
    setWishlist((prev) => (prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]));
  };

  const cartDetails = cart
    .map((ci) => {
      const product = bazar?.products.find((p) => p.id === ci.productId);
      if (!product) return null;
      const seller = sellers.find((s) => s.id === product.sellerId);
      const unitRate = getApplicablePrice(product);
      const lineSub = unitRate * ci.quantity;
      const lineDisc = Math.min(Math.max(0, product.discountPaise), unitRate) * ci.quantity;
      const taxable = Math.max(0, lineSub - lineDisc);
      const lineGst = Math.round((taxable * product.gstPercent) / 100);
      return { ...ci, product, seller, unitRate, lineSub, lineDisc, lineGst, lineTotal: taxable + lineGst };
    })
    .filter(Boolean) as Array<{
    productId: string;
    quantity: number;
    product: BazarProduct;
    seller: (typeof sellers)[number] | undefined;
    unitRate: number;
    lineSub: number;
    lineDisc: number;
    lineGst: number;
    lineTotal: number;
  }>;

  const cartGrandTotalPaise = cartDetails.reduce((s, d) => s + d.lineTotal, 0);
  const cartTotalCount = cart.reduce((s, c) => s + c.quantity, 0);

  const handlePlaceOrders = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canOrder) {
      notify('error', 'Your role does not have order placement permission.');
      return;
    }
    if (cartDetails.length === 0) return;

    const myMember = currentMembership?.linkedMemberId
      ? db.members.find((m) => m.id === currentMembership.linkedMemberId)
      : undefined;
    const myShgId = currentMembership?.assignedShgIds?.[0] || myMember?.shgId || '';
    const myShg = db.shgs.find((s) => s.id === myShgId);
    const myClusterId = currentMembership?.assignedClusterIds?.[0] || myShg?.clusterId || '';
    const myCluster = db.clusters.find((c) => c.id === myClusterId);

    const buyerName =
      buyerType === 'cluster'
        ? `${myCluster?.nameEn || 'Cluster'} (Bulk)`
        : buyerType === 'shg'
          ? myShg?.nameEn || 'SHG Order'
          : myMember?.fullNameEn || currentUser?.name || 'Member Buyer';

    const bySeller = new Map<string, typeof cartDetails>();
    for (const item of cartDetails) {
      const arr = bySeller.get(item.product.sellerId) || [];
      arr.push(item);
      bySeller.set(item.product.sellerId, arr);
    }

    // Run the pure service synchronously so the toast reports the real
    // order count / error (mutateDb updaters run later).
    let nextDb = db;
    let createdCount = 0;
    for (const [sId, items] of bySeller.entries()) {
      const res = createBazarOrder(
        nextDb,
        {
          organizationId: orgId,
          buyerType,
          buyerMemberId: buyerType === 'individual_member' ? myMember?.id || currentMembership?.linkedMemberId : undefined,
          buyerShgId: myShgId,
          buyerClusterId: myClusterId,
          buyerName,
          sellerId: sId,
          deliveryDate,
          deliveryAddress,
          paymentMode,
          isBulkOrder: isBulkOrder || buyerType !== 'individual_member',
          cartItems: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        },
        {
          userId: currentUser?.id || 'system',
          userName: currentUser?.name || 'System',
          roleCode: session.activeRoleCode || roleCodes[0] || 'bazar_buyer',
          roleCodes: session.activeRoleCode ? [session.activeRoleCode] : roleCodes,
        }
      );
      if (!res.ok) {
        notify('error', res.message);
        return;
      }
      nextDb = res.db;
      createdCount += 1;
    }
    const finalDb = nextDb;
    mutateDb(() => finalDb);

    setCart([]);
    setCartOpen(false);
    notify('success', `Submitted ${createdCount} order(s) successfully!`);
    navigate('/bazar/orders');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.storefront')}
        subtitle={
          language === 'mr'
            ? `${currentOrg?.nameMr || ''} • केवळ मंजूर व सक्रिय गट उत्पादने`
            : `${currentOrg?.nameEn || ''} • Approved, active products within your authorized SHG network`
        }
        badge={showWholesale ? 'Wholesale + Retail View' : 'Member Retail View'}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => navigate('/bazar/orders')}>
              My Orders & Demands
            </Button>
            <Button size="sm" onClick={() => setCartOpen(true)}>
              <ShoppingCart className="w-4 h-4" /> {t('bazar.cart')} ({cartTotalCount})
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryId('')}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
              categoryId === '' ? 'bg-navy-800 text-white border-navy-800' : 'bg-white text-slate-700 border-surface-border hover:bg-navy-50'
            }`}
          >
            All Categories
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategoryId(c.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                categoryId === c.id ? 'bg-navy-800 text-white border-navy-800' : 'bg-white text-slate-700 border-surface-border hover:bg-navy-50'
              }`}
            >
              {c.groupCode}: {language === 'mr' ? c.nameMr : c.nameEn}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">Order As:</span>
          <select
            className="text-xs font-semibold bg-white border border-surface-border rounded-lg px-2.5 py-1.5 text-navy-900"
            value={buyerType}
            onChange={(e) => {
              const bt = e.target.value as BazarOrder['buyerType'];
              setBuyerType(bt);
              setIsBulkOrder(bt !== 'individual_member');
            }}
          >
            <option value="individual_member">Individual Member (Retail)</option>
            {canSeeBulkSHG && <option value="shg">SHG Representative (Wholesale/Bulk)</option>}
            {canSeeBulkCluster && <option value="cluster">Cluster Representative (Bulk)</option>}
          </select>
        </div>
      </div>

      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              className={`${inputCls} pl-9`}
              placeholder="Search item, masala, rice, SHG seller..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className={inputCls} value={clusterFilter} onChange={(e) => setClusterFilter(e.target.value)}>
            <option value="">All Clusters</option>
            {clusters.map((c) => <option key={c.id} value={c.id}>{c.nameEn}</option>)}
          </select>
          <select className={inputCls} value={shgFilter} onChange={(e) => setShgFilter(e.target.value)}>
            <option value="">All Selling SHGs</option>
            {shgs.map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
          </select>
          <select className={inputCls} value={sellerFilter} onChange={(e) => setSellerFilter(e.target.value)}>
            <option value="">All Registered Sellers</option>
            {sellers.map((s) => <option key={s.id} value={s.id}>{s.shopNameEn || s.memberNameEn}</option>)}
          </select>
          <div className="flex gap-1.5">
            <input type="number" className={inputCls} placeholder="Max ₹" value={maxPriceRs} onChange={(e) => setMaxPriceRs(e.target.value)} />
            <select className={inputCls} value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
              <option value="name">A–Z</option>
              <option value="price_asc">₹ Low–High</option>
              <option value="price_desc">₹ High–Low</option>
              <option value="stock">Stock</option>
            </select>
          </div>
        </div>
        <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-surface-border text-xs text-slate-500">
          <span>Showing {visibleProducts.length} approved product(s)</span>
          <button
            type="button"
            onClick={() => setWishlistOnly(!wishlistOnly)}
            className={`inline-flex items-center gap-1 font-medium ${wishlistOnly ? 'text-rose-600' : 'text-slate-600 hover:text-navy-900'}`}
          >
            <Heart className={`w-3.5 h-3.5 ${wishlistOnly ? 'fill-rose-600' : ''}`} />
            Wishlist ({wishlist.length})
          </button>
        </div>
      </Card>

      {visibleProducts.length === 0 ? (
        <Card>
          <div className="py-12 text-center text-slate-500 text-sm">
            No approved products match your filters in {currentOrg?.nameEn}.
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {visibleProducts.map((p) => {
            const seller = sellers.find((s) => s.id === p.sellerId);
            const cat = categories.find((c) => c.id === p.categoryId);
            const pricePaise = getApplicablePrice(p);
            const inCart = cart.find((c) => c.productId === p.id);
            const isWished = wishlist.includes(p.id);
            const availableQty = stockOf(p);
            const lowStock = availableQty <= p.minimumStockQty;

            return (
              <div key={p.id} className="bg-white rounded-xl border border-surface-border shadow-card overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="h-28 bg-gradient-to-br from-navy-50 to-amber-50/70 p-3 flex flex-col justify-between border-b border-surface-border">
                    <div className="flex items-start justify-between gap-2">
                      <Badge tone="navy">{cat?.groupCode || p.groupCode} • {p.weight}</Badge>
                      <button
                        type="button"
                        onClick={() => toggleWishlist(p.id)}
                        className="p-1 rounded-full bg-white/80 hover:bg-white text-slate-500 hover:text-rose-600"
                      >
                        <Heart className={`w-3.5 h-3.5 ${isWished ? 'fill-rose-600 text-rose-600' : ''}`} />
                      </button>
                    </div>
                    <div className="flex items-end justify-between">
                      <div className="text-[11px] font-mono text-navy-700">{p.itemCode}</div>
                      <Badge tone={availableQty <= 0 ? 'red' : lowStock ? 'amber' : 'green'}>
                        {availableQty <= 0 ? 'Out of stock' : `${availableQty} × ${bazarPackLabel(p.weight, p.unit)} left`}
                      </Badge>
                    </div>
                  </div>

                  <div className="p-3.5 space-y-2">
                    <div>
                      <h3 className="text-sm font-bold text-navy-900 leading-snug">{language === 'mr' ? p.nameMr : p.nameEn}</h3>
                      <p className="text-[11px] text-slate-500 truncate">{language === 'mr' ? p.nameEn : p.nameMr}</p>
                    </div>

                    <div className="text-[11px] text-slate-600 bg-surface-muted rounded-lg px-2.5 py-1.5">
                      <div className="font-semibold text-navy-800 flex items-center gap-1 truncate">
                        <Store className="w-3 h-3 shrink-0" /> {seller?.shopNameEn || seller?.memberNameEn}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">{seller?.shgNameEn} • {seller?.clusterNameEn}</div>
                    </div>

                    <div className="flex items-baseline justify-between pt-1">
                      <div>
                        <span className="text-base font-bold text-navy-900">{formatCurrency(pricePaise)}</span>
                        <span className="text-[11px] text-slate-500 ml-1">/ {bazarPackLabel(p.weight, p.unit)}</span>
                      </div>
                      <span className="text-[11px] text-slate-400 line-through">MRP {formatCurrency(p.mrpPaise)}</span>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                      <span>{showWholesale ? `Wholesale (Retail ${formatCurrency(p.retailRatePaise)})` : 'Retail Rate'}</span>
                      <span>GST {p.gstPercent}%</span>
                    </div>
                  </div>
                </div>

                <div className="px-3.5 pb-3.5 pt-2 border-t border-surface-border flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => setDetailProduct(p)}>
                    <Eye className="w-3.5 h-3.5" /> Details
                  </Button>
                  {inCart ? (
                    <div className="flex-1 flex items-center justify-between border border-navy-600 rounded-lg px-2 py-1 bg-navy-50">
                      <button type="button" onClick={() => updateCartQty(p.id, inCart.quantity - 1)} className="p-0.5 text-navy-800"><Minus className="w-3.5 h-3.5" /></button>
                      <span className="text-xs font-bold text-navy-900">{inCart.quantity}</span>
                      <button type="button" onClick={() => updateCartQty(p.id, inCart.quantity + 1)} className="p-0.5 text-navy-800"><Plus className="w-3.5 h-3.5" /></button>
                    </div>
                  ) : (
                    <Button size="sm" className="flex-1" disabled={availableQty <= 0} onClick={() => addToCart(p)}>
                      <ShoppingCart className="w-3.5 h-3.5" /> {t('bazar.addToCart')}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(detailProduct)}
        onClose={() => setDetailProduct(null)}
        title={detailProduct ? `${detailProduct.itemCode} — ${language === 'mr' ? detailProduct.nameMr : detailProduct.nameEn}` : ''}
        size="md"
      >
        {detailProduct && (() => {
          const seller = sellers.find((s) => s.id === detailProduct.sellerId);
          return (
            <div className="space-y-3 text-xs">
              <p className="text-slate-700 leading-relaxed">{detailProduct.description}</p>
              <div className="grid grid-cols-2 gap-2 bg-surface-muted p-3 rounded-lg">
                <div><span className="text-slate-500">Category Group:</span> <strong>{detailProduct.groupCode}</strong></div>
                <div><span className="text-slate-500">SKU / Barcode:</span> <strong>{detailProduct.sku}</strong></div>
                <div><span className="text-slate-500">Pack Weight / Unit:</span> <strong>{detailProduct.weight} ({detailProduct.unit})</strong></div>
                <div><span className="text-slate-500">Available Stock:</span> <strong>{stockOf(detailProduct)} × {bazarPackLabel(detailProduct.weight, detailProduct.unit)}</strong></div>
                <div><span className="text-slate-500">Retail Price:</span> <strong>{formatCurrency(detailProduct.retailRatePaise)} / {bazarPackLabel(detailProduct.weight, detailProduct.unit)}</strong></div>
                {showWholesale && <div><span className="text-slate-500">Wholesale Price:</span> <strong>{formatCurrency(detailProduct.wholesaleRatePaise)} / {bazarPackLabel(detailProduct.weight, detailProduct.unit)}</strong></div>}
                <div><span className="text-slate-500">MRP:</span> <strong>{formatCurrency(detailProduct.mrpPaise)}</strong></div>
                <div><span className="text-slate-500">GST Rate:</span> <strong>{detailProduct.gstPercent}%</strong></div>
              </div>
              <div className="p-3 rounded-lg border border-surface-border">
                <div className="font-semibold text-navy-900">Selling SHG Enterprise</div>
                <div className="text-slate-700 mt-0.5">{seller?.shopNameEn || seller?.memberNameEn}</div>
                <div className="text-slate-500">{seller?.shgNameEn} • {seller?.clusterNameEn}</div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" onClick={() => setDetailProduct(null)}>Close</Button>
                <Button size="sm" disabled={stockOf(detailProduct) <= 0} onClick={() => { addToCart(detailProduct); setDetailProduct(null); }}>
                  <ShoppingCart className="w-4 h-4" /> {t('bazar.addToCart')}
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal open={cartOpen} onClose={() => setCartOpen(false)} title={`${t('bazar.cart')} (${cartTotalCount} items)`} size="lg">
        {cartDetails.length === 0 ? (
          <div className="py-10 text-center space-y-2 text-slate-500 text-sm">
            <Package className="w-8 h-8 mx-auto text-slate-400" />
            <p>Your Bazar cart is empty.</p>
          </div>
        ) : (
          <form onSubmit={handlePlaceOrders} className="space-y-4">
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {cartDetails.map((item) => (
                <div key={item.productId} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-surface-border">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-navy-900 truncate">{language === 'mr' ? item.product.nameMr : item.product.nameEn}</div>
                    <div className="text-[11px] text-slate-500">Seller: {item.seller?.shopNameEn || item.seller?.memberNameEn} • {formatCurrency(item.unitRate)} / {bazarPackLabel(item.product.weight, item.product.unit)} + GST {item.product.gstPercent}%</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => updateCartQty(item.productId, item.quantity - 1)} className="p-1 rounded border border-surface-border"><Minus className="w-3 h-3" /></button>
                    <span className="text-xs font-bold w-6 text-center">{item.quantity}</span>
                    <button type="button" onClick={() => updateCartQty(item.productId, item.quantity + 1)} className="p-1 rounded border border-surface-border"><Plus className="w-3 h-3" /></button>
                    <span className="text-xs font-bold text-navy-900 w-20 text-right">{formatCurrency(item.lineTotal)}</span>
                    <button type="button" onClick={() => updateCartQty(item.productId, 0)} className="p-1 text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-surface-border">
              <FormField label="Expected Delivery Date" required>
                <input type="date" className={inputCls} value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} required />
              </FormField>
              <FormField label="Payment Mode" required>
                <select className={inputCls} value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as BazarOrder['paymentMode'])}>
                  <option value="bank">Bank Transfer / NEFT</option>
                  <option value="upi">UPI</option>
                  <option value="cash">Cash on Settlement</option>
                  {settings.allowCreditSales && <option value="credit">Authorized Credit</option>}
                </select>
              </FormField>
              <FormField label="Order Classification">
                <label className="flex items-center gap-2 h-9 text-xs text-slate-700">
                  <input type="checkbox" checked={isBulkOrder} onChange={(e) => setIsBulkOrder(e.target.checked)} />
                  <span>Mark as Bulk Order (Approval Queue; wholesale rate needs SHG/Cluster buyer)</span>
                </label>
              </FormField>
            </div>

            <FormField label="Delivery Address" required>
              <input className={inputCls} value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} required />
            </FormField>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-surface-border">
              <div>
                <div className="text-[11px] text-slate-500">Orders are automatically split per Seller SHG</div>
                <div className="text-base font-bold text-navy-900">Grand Total: {formatCurrency(cartGrandTotalPaise)}</div>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setCartOpen(false)}>Continue Browsing</Button>
                <Button type="submit" size="sm"><CheckCircle2 className="w-4 h-4" /> {t('bazar.checkout')}</Button>
              </div>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
