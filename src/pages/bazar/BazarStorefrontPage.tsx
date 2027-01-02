import React, { useEffect, useMemo, useRef, useState } from 'react';
import i18n from '../../i18n';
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
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [wishlistOnly, setWishlistOnly] = useState(false);

  const [cart, setCart] = useState<Array<{ productId: string; quantity: number }>>([]);

  // Cart + wishlist persist per user AND per organization in
  // localStorage (previously the wishlist was one global seed list
  // shared by every login, and the cart vanished on reload).
  // Switching user/org loads that identity's own saved lists.
  const cartStorageKey = `bachat_gat_bazar_cart:${orgId}:${currentUser?.id || 'anonymous'}`;
  const wishlistStorageKey = `bachat_gat_bazar_wishlist:${orgId}:${currentUser?.id || 'anonymous'}`;
  const loadedStorageKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${cartStorageKey}|${wishlistStorageKey}`;
    if (loadedStorageKeyRef.current === key) return;
    loadedStorageKeyRef.current = key;
    const orgProductIds = new Set(
      (bazar?.products || []).filter((prod) => prod.organizationId === orgId).map((prod) => prod.id)
    );
    try {
      const rawCart = window.localStorage.getItem(cartStorageKey);
      const parsedCart = rawCart ? (JSON.parse(rawCart) as Array<{ productId: string; quantity: number }>) : [];
      setCart(
        Array.isArray(parsedCart)
          ? parsedCart.filter(
              (c) => c && orgProductIds.has(c.productId) && Number.isFinite(c.quantity) && c.quantity > 0
            )
          : []
      );
    } catch {
      setCart([]);
    }
    try {
      const rawWishlist = window.localStorage.getItem(wishlistStorageKey);
      const parsedWishlist = rawWishlist ? (JSON.parse(rawWishlist) as string[]) : [];
      setWishlist(
        Array.isArray(parsedWishlist)
          ? parsedWishlist.filter((id) => typeof id === 'string' && orgProductIds.has(id))
          : []
      );
    } catch {
      setWishlist([]);
    }
    // bazar products are only used to prune stale ids at load time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartStorageKey, wishlistStorageKey, orgId]);
  useEffect(() => {
    if (loadedStorageKeyRef.current !== `${cartStorageKey}|${wishlistStorageKey}`) return;
    try {
      window.localStorage.setItem(cartStorageKey, JSON.stringify(cart));
      window.localStorage.setItem(wishlistStorageKey, JSON.stringify(wishlist));
    } catch {
      // Storage full/blocked: cart still works for this session.
    }
  }, [cart, wishlist, cartStorageKey, wishlistStorageKey]);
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
    return <AccessRestricted reason={i18n.t('ui.noPermissionStorefront')} />;
  }

  const addToCart = (p: BazarProduct) => {
    if (stockOf(p) <= 0) {
      notify('error', i18n.t('ui.productOutOfStock', { name: language === 'mr' ? p.nameMr : p.nameEn }));
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.productId === p.id);
      if (existing) {
        if (existing.quantity + 1 > stockOf(p)) {
          notify('error', i18n.t('ui.maxAvailableStock', { qty: stockOf(p), pack: bazarPackLabel(p.weight, p.unit) }));
          return prev;
        }
        return prev.map((c) => (c.productId === p.id ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [...prev, { productId: p.id, quantity: 1 }];
    });
    notify('success', i18n.t('ui.addedToCart', { name: language === 'mr' ? p.nameMr : p.nameEn }));
  };

  const updateCartQty = (productId: string, nextQty: number) => {
    const p = bazar?.products.find((pr) => pr.id === productId);
    if (!p) return;
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.productId !== productId));
      return;
    }
    if (!Number.isFinite(nextQty)) {
      notify('error', i18n.t('ui.quantityMustBeAValidNumber'));
      return;
    }
    if (nextQty > stockOf(p)) {
      notify('error', i18n.t('ui.cannotExceedStock', { qty: stockOf(p), pack: bazarPackLabel(p.weight, p.unit) }));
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
      notify('error', i18n.t('ui.yourRoleDoesNotHaveOrderPlacementPermission'));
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
    notify('success', i18n.t('ui.submittedOrders', { count: createdCount }));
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
        badge={showWholesale ? i18n.t('ui.wholesaleRetailView') : i18n.t('ui.memberRetailView')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => navigate('/bazar/orders')}>{i18n.t('ui.myOrdersDemands')} </Button>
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
          >{i18n.t('ui.allCategories')} </button>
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
          <span className="text-xs text-slate-500">{i18n.t('ui.orderAs')}</span>
          <select
            className="text-xs font-semibold bg-white border border-surface-border rounded-lg px-2.5 py-1.5 text-navy-900"
            value={buyerType}
            onChange={(e) => {
              const bt = e.target.value as BazarOrder['buyerType'];
              setBuyerType(bt);
              setIsBulkOrder(bt !== 'individual_member');
            }}
          >
            <option value="individual_member">{i18n.t('ui.individualMemberRetail')}</option>
            {canSeeBulkSHG && <option value="shg">{i18n.t('ui.shgRepresentativeWholesaleBulk')}</option>}
            {canSeeBulkCluster && <option value="cluster">{i18n.t('ui.clusterRepresentativeBulk')}</option>}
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
              placeholder={i18n.t('ui.searchItemMasalaRiceShgSeller')} value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className={inputCls} value={clusterFilter} onChange={(e) => setClusterFilter(e.target.value)}>
            <option value="">{i18n.t('ui.allClusters')}</option>
            {clusters.map((c) => <option key={c.id} value={c.id}>{c.nameEn}</option>)}
          </select>
          <select className={inputCls} value={shgFilter} onChange={(e) => setShgFilter(e.target.value)}>
            <option value="">{i18n.t('ui.allSellingShgs')}</option>
            {shgs.map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
          </select>
          <select className={inputCls} value={sellerFilter} onChange={(e) => setSellerFilter(e.target.value)}>
            <option value="">{i18n.t('ui.allRegisteredSellers')}</option>
            {sellers.map((s) => <option key={s.id} value={s.id}>{s.shopNameEn || s.memberNameEn}</option>)}
          </select>
          <div className="flex gap-1.5">
            <input type="number" className={inputCls} placeholder={i18n.t('ui.max')} value={maxPriceRs} onChange={(e) => setMaxPriceRs(e.target.value)} />
            <select className={inputCls} value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
              <option value="name">A–Z</option>
              <option value="price_asc">₹ Low–High</option>
              <option value="price_desc">₹ High–Low</option>
              <option value="stock">{i18n.t('ui.stock')}</option>
            </select>
          </div>
        </div>
        <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-surface-border text-xs text-slate-500">
          <span>{i18n.t('ui.showingApprovedProducts', { count: visibleProducts.length })}</span>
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
                        {availableQty <= 0 ? i18n.t('ui.outOfStock') : i18n.t('ui.leftCount', { qty: availableQty, pack: bazarPackLabel(p.weight, p.unit) })}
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
                    <Eye className="w-3.5 h-3.5" /> {i18n.t('ui.details')} </Button>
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
                <div><span className="text-slate-500">{i18n.t('ui.categoryGroup3dce')}</span> <strong>{detailProduct.groupCode}</strong></div>
                <div><span className="text-slate-500">{i18n.t('ui.skuBarcode')}</span> <strong>{detailProduct.sku}</strong></div>
                <div><span className="text-slate-500">{i18n.t('ui.packWeightUnit')}</span> <strong>{detailProduct.weight} ({detailProduct.unit})</strong></div>
                <div><span className="text-slate-500">{i18n.t('ui.availableStock')}</span> <strong>{stockOf(detailProduct)} × {bazarPackLabel(detailProduct.weight, detailProduct.unit)}</strong></div>
                <div><span className="text-slate-500">{i18n.t('ui.retailPrice')}</span> <strong>{formatCurrency(detailProduct.retailRatePaise)} / {bazarPackLabel(detailProduct.weight, detailProduct.unit)}</strong></div>
                {showWholesale && <div><span className="text-slate-500">{i18n.t('ui.wholesalePrice')}</span> <strong>{formatCurrency(detailProduct.wholesaleRatePaise)} / {bazarPackLabel(detailProduct.weight, detailProduct.unit)}</strong></div>}
                <div><span className="text-slate-500">{i18n.t('ui.mrp4287')}</span> <strong>{formatCurrency(detailProduct.mrpPaise)}</strong></div>
                <div><span className="text-slate-500">{i18n.t('ui.gstRate')}</span> <strong>{detailProduct.gstPercent}%</strong></div>
              </div>
              <div className="p-3 rounded-lg border border-surface-border">
                <div className="font-semibold text-navy-900">{i18n.t('ui.sellingShgEnterprise')}</div>
                <div className="text-slate-700 mt-0.5">{seller?.shopNameEn || seller?.memberNameEn}</div>
                <div className="text-slate-500">{seller?.shgNameEn} • {seller?.clusterNameEn}</div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" onClick={() => setDetailProduct(null)}>{i18n.t('app.close')}</Button>
                <Button size="sm" disabled={stockOf(detailProduct) <= 0} onClick={() => { addToCart(detailProduct); setDetailProduct(null); }}>
                  <ShoppingCart className="w-4 h-4" /> {t('bazar.addToCart')}
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal open={cartOpen} onClose={() => setCartOpen(false)} title={i18n.t('ui.cartItems', { cart: t('bazar.cart'), count: cartTotalCount })} size="lg">
        {cartDetails.length === 0 ? (
          <div className="py-10 text-center space-y-2 text-slate-500 text-sm">
            <Package className="w-8 h-8 mx-auto text-slate-400" />
            <p>{i18n.t('ui.yourBazarCartIsEmpty')}</p>
          </div>
        ) : (
          <form onSubmit={handlePlaceOrders} className="space-y-4">
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {cartDetails.map((item) => (
                <div key={item.productId} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-surface-border">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-navy-900 truncate">{language === 'mr' ? item.product.nameMr : item.product.nameEn}</div>
                    <div className="text-[11px] text-slate-500">{i18n.t('ui.sellerRatePackGst', { seller: item.seller?.shopNameEn || item.seller?.memberNameEn, rate: formatCurrency(item.unitRate), pack: bazarPackLabel(item.product.weight, item.product.unit), gst: item.product.gstPercent })}</div>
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
              <FormField label={i18n.t('ui.expectedDeliveryDate')} required>
                <input type="date" className={inputCls} value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} required />
              </FormField>
              <FormField label={i18n.t('finance.paymentMode')} required>
                <select className={inputCls} value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as BazarOrder['paymentMode'])}>
                  <option value="bank">{i18n.t('ui.bankTransferNeft')}</option>
                  <option value="upi">UPI</option>
                  <option value="cash">{i18n.t('ui.cashOnSettlement')}</option>
                  {settings.allowCreditSales && <option value="credit">{i18n.t('ui.authorizedCredit')}</option>}
                </select>
              </FormField>
              <FormField label={i18n.t('ui.orderClassification')}>
                <label className="flex items-center gap-2 h-9 text-xs text-slate-700">
                  <input type="checkbox" checked={isBulkOrder} onChange={(e) => setIsBulkOrder(e.target.checked)} />
                  <span>Mark as Bulk Order (Approval Queue; wholesale rate needs SHG/Cluster buyer)</span>
                </label>
              </FormField>
            </div>

            <FormField label={i18n.t('ui.deliveryAddress')} required>
              <input className={inputCls} value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} required />
            </FormField>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-surface-border">
              <div>
                <div className="text-[11px] text-slate-500">{i18n.t('ui.ordersAreAutomaticallySplitPerSellerShg')}</div>
                <div className="text-base font-bold text-navy-900">Grand Total: {formatCurrency(cartGrandTotalPaise)}</div>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setCartOpen(false)}>{i18n.t('ui.continueBrowsing')}</Button>
                <Button type="submit" size="sm"><CheckCircle2 className="w-4 h-4" /> {t('bazar.checkout')}</Button>
              </div>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
