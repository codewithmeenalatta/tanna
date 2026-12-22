import { Router } from 'express';
import mongoose from 'mongoose';
import * as account from '../controllers/account.controller';
import * as adminCatalog from '../controllers/admin.catalog.controller';
import * as adminOps from '../controllers/admin.ops.controller';
import * as auth from '../controllers/auth.controller';
import * as cart from '../controllers/cart.controller';
import * as dress from '../controllers/dress.controller';
import * as order from '../controllers/order.controller';
import * as payment from '../controllers/payment.controller';
import * as subscription from '../controllers/subscription.controller';
import * as tryon from '../controllers/tryon.controller';
import { optionalAuth, requireAuth, requireRole, requireVerifiedEmail } from '../middlewares/auth';
import { authLimiter, otpLimiter, trackLimiter, tryOnLimiter } from '../middlewares/rateLimit';
import { upload } from '../middlewares/upload';
import { validateBody, validateQuery } from '../middlewares/validate';
import * as s from '../validators/schemas';

export const api = Router();

// For Render's health check and uptime monitors: 503 while the database is down, and nothing private.
api.get('/health', (_req, res) => {
  const up = mongoose.connection.readyState === 1;
  res.status(up ? 200 : 503).json({
    success: up,
    data: { status: up ? 'ok' : 'degraded', db: up ? 'connected' : 'disconnected', uptime: Math.round(process.uptime()), timestamp: new Date().toISOString() },
  });
});

/* Auth */
api.post('/auth/register', authLimiter, validateBody(s.registerSchema), auth.register);
api.post('/auth/login', authLimiter, validateBody(s.loginSchema), auth.login);
api.post('/auth/logout', auth.logout);
api.get('/auth/me', optionalAuth, auth.me);
api.post('/auth/verify-email/send', requireAuth, otpLimiter, auth.sendVerifyCode);
api.post('/auth/verify-email', requireAuth, otpLimiter, validateBody(s.otpSchema), auth.verifyEmail);
api.post('/auth/password/forgot', otpLimiter, validateBody(s.forgotPasswordSchema), auth.forgotPassword);
api.post('/auth/password/reset', otpLimiter, validateBody(s.resetPasswordSchema), auth.resetPassword);

/* Catalog */
api.get('/dresses', validateQuery(s.dressListQuery), dress.listDresses);
api.get('/dresses/meta', dress.catalogMeta);
api.get('/dresses/:slug', dress.getDress);
api.post('/size-finder', optionalAuth, validateBody(s.sizeFinderSchema), dress.sizeFinder);
api.get('/plans', subscription.listPlans);

/* Try-on */
api.get('/tryon/engine', tryon.engineInfo);
api.post('/tryon/photo', requireAuth, requireVerifiedEmail, tryOnLimiter, upload.single('photo'), tryon.photoTryOn);
api.post('/tryon/snapshot', requireAuth, tryOnLimiter, upload.single('image'), tryon.liveSnapshot);
api.post('/tryon/track', trackLimiter, optionalAuth, validateBody(s.trackSchema), tryon.trackLiveTryOn);
api.get('/tryon/looks', requireAuth, validateQuery(s.lookListQuery), tryon.listLooks);
api.get('/tryon/looks/:id', requireAuth, tryon.getLook);
api.patch('/tryon/looks/:id', requireAuth, validateBody(s.lookUpdateSchema), tryon.updateLook);
api.delete('/tryon/looks/:id', requireAuth, tryon.deleteLook);

/* Cart */
api.get('/delivery/:pincode', cart.deliveryEstimate);
api.get('/cart', requireAuth, cart.getCart);
api.post('/cart/items', requireAuth, validateBody(s.cartAddSchema), cart.addToCart);
api.patch('/cart/items/:itemId', requireAuth, validateBody(s.cartUpdateSchema), cart.updateCartItem);
api.delete('/cart/items/:itemId', requireAuth, cart.removeCartItem);
api.post('/cart/merge', requireAuth, validateBody(s.cartMergeSchema), cart.mergeCart);
api.delete('/cart', requireAuth, cart.clearCart);

/* Orders */
api.post('/orders/cod-code', requireAuth, requireVerifiedEmail, otpLimiter, order.sendCodCode);
api.post('/orders', requireAuth, requireVerifiedEmail, validateBody(s.orderCreateSchema), order.createOrder);
api.get('/orders', requireAuth, order.listMyOrders);
api.get('/orders/:number', requireAuth, order.getMyOrder);
api.post('/orders/:number/cancel', requireAuth, order.cancelMyOrder);
api.get('/orders/:number/invoice', requireAuth, order.myOrderInvoice);
api.post('/orders/:number/pay', requireAuth, requireVerifiedEmail, order.payMyOrder);

/* Payments (Razorpay) */
api.post('/payments/verify', requireAuth, validateBody(s.paymentVerifySchema), payment.verifyPayment);
api.post('/payments/webhook', payment.razorpayWebhook);

/* Account */
api.get('/account/overview', requireAuth, account.overview);
api.patch('/account/profile', requireAuth, validateBody(s.profileUpdateSchema), account.updateProfile);
api.put('/account/measurements', requireAuth, validateBody(s.measurementsSchema), account.updateMeasurements);
api.post('/account/password', requireAuth, authLimiter, validateBody(s.passwordChangeSchema), account.changePassword);
api.post('/account/addresses', requireAuth, validateBody(s.addressSchema), account.addAddress);
api.put('/account/addresses/:id', requireAuth, validateBody(s.addressSchema), account.updateAddress);
api.delete('/account/addresses/:id', requireAuth, account.deleteAddress);
api.get('/account/wishlist', requireAuth, account.getWishlist);
api.post('/account/wishlist/:dressId', requireAuth, account.addToWishlist);
api.delete('/account/wishlist/:dressId', requireAuth, account.removeFromWishlist);
api.get('/account/credits', requireAuth, account.creditHistory);

/* Subscription */
api.get('/subscription', requireAuth, subscription.mySubscription);
api.post('/subscription/change', requireAuth, validateBody(s.upgradeSchema), subscription.changePlan);

/* Admin */
const admin = Router();
admin.use(requireAuth, requireRole('admin'));
admin.get('/analytics', validateQuery(s.analyticsQuery), adminOps.analytics);

const dressFiles = upload.fields([
  { name: 'images', maxCount: 5 },
  { name: 'layer', maxCount: 1 },
]);
admin.get('/dresses', validateQuery(s.adminDressListQuery), adminCatalog.adminListDresses);
admin.get('/dresses/:id', adminCatalog.adminGetDress);
admin.post('/dresses', dressFiles, adminCatalog.adminCreateDress);
admin.patch('/dresses/:id', dressFiles, adminCatalog.adminUpdateDress);
admin.delete('/dresses/:id', adminCatalog.adminDeleteDress);

admin.get('/sync', adminCatalog.syncOverview);
admin.post('/sync', adminCatalog.startSync);
admin.get('/sync/runs/:id', adminCatalog.getSyncRun);
admin.post('/sync/publish', adminCatalog.publishImported);

admin.get('/orders', validateQuery(s.adminOrderListQuery), adminOps.adminListOrders);
admin.get('/orders/export.csv', adminOps.exportOrdersCsv);
admin.patch('/orders/:id/status', validateBody(s.orderStatusSchema), adminOps.adminUpdateOrderStatus);

admin.get('/users', validateQuery(s.adminUserListQuery), adminOps.adminListUsers);
admin.get('/users/:id', adminOps.adminGetUser);
admin.patch('/users/:id', validateBody(s.adminUserUpdateSchema), adminOps.adminUpdateUser);
admin.post('/users/:id/credits', validateBody(s.creditAdjustSchema), adminOps.adminAdjustCredits);

admin.get('/engine', adminOps.getEngine);
admin.put('/engine', validateBody(s.engineUpdateSchema), adminOps.putEngine);

api.use('/admin', admin);
