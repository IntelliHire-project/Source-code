import React, { useState, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  CreditCard,
  Lock,
  ShieldCheck,
  CheckCircle2,
  Shield,
  Globe,
  Bell,
  Link2,
  Headphones,
  Zap,
  Loader2,
} from 'lucide-react';
import RecruiterSidebar from '../../../components/common/RecruiterSidebar';
import TopBar from '../../../components/TopBar/TopBar';
import { initiateCardPayment } from '../../../api/paymentApi';
import '../../../style.css';
import './CompleteYourPurchasePage.css';

const CHECKOUT_STATE_KEY = 'intellihire_card_checkout_state';

const TOTAL_PAYABLE = 'LKR 2,497.50';

const COST_ROWS = [
  { label: 'Premium Vacancy Listing', value: 'LKR 2,250.00' },
  { label: 'Processing Fee', value: 'LKR 0.00' },
  { label: 'VAT (11%)', value: 'LKR 247.50' },
];

const INCLUDED_ITEMS = [
  { icon: Globe, label: '30 Days Global Visibility' },
  { icon: Zap, label: 'Unlimited AI Matching Rounds' },
  { icon: Bell, label: 'Priority Email Notifications' },
  { icon: Link2, label: 'Public Shareable Link' },
];

const loadPayHereScript = (src) =>
  new Promise((resolve, reject) => {
    if (window.payhere) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Could not load the PayHere checkout.'));
    document.body.appendChild(script);
  });

function CompleteYourPurchasePage() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  // Survives the PayHere redirect round-trip (return/cancel URLs reload the
  // page without router state) so retries can reuse the pending payment.
  const [checkoutState] = useState(() => {
    let saved = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(CHECKOUT_STATE_KEY) || 'null');
    } catch {
      saved = null;
    }
    if (location.state && (location.state.formState || location.state.vacancy || location.state.paymentReference)) {
      const merged = { ...(saved || {}), ...location.state };
      if (merged.formState || merged.vacancy) {
        sessionStorage.setItem(CHECKOUT_STATE_KEY, JSON.stringify(merged));
      }
      return merged;
    }
    return saved;
  });

  const vacancy = checkoutState?.formState || checkoutState?.vacancy || null;
  const vacancyTitle = vacancy?.jobTitle || vacancy?.title || 'Job vacancy';
  const pendingPaymentReference = checkoutState?.paymentReference || null;

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const orderIdLabel = useMemo(
    () => pendingPaymentReference || `ORD-${Date.now().toString(36).toUpperCase()}`,
    [pendingPaymentReference]
  );

  const handlePay = useCallback(async () => {
    if (!vacancy) {
      setError('Vacancy details are missing. Return to the vacancy preview and start again.');
      return;
    }

    setIsSubmitting(true);
    setError('');
    try {
      const response = await initiateCardPayment({
        vacancy,
        paymentReference: pendingPaymentReference,
      });

      sessionStorage.setItem(
        CHECKOUT_STATE_KEY,
        JSON.stringify({ ...checkoutState, paymentReference: response.payment.payment_reference })
      );

      await loadPayHereScript(response.checkoutUrl);
      window.payhere.startPayment({
        ...response.checkout,
        onCompleted: (paymentId) => {
          navigate(
            `/recruiter/payment-status?method=card&order_id=${encodeURIComponent(response.payment.payment_reference)}`,
            { state: { paymentMethod: 'card', paymentId, vacancyTitle } }
          );
        },
        onDismissed: () => {
          navigate(
            `/recruiter/payment-status?method=card&cancelled=1&order_id=${encodeURIComponent(response.payment.payment_reference)}`,
            { state: { paymentMethod: 'card', vacancyTitle } }
          );
        },
        onError: (errorMessage) => {
          setError(
            typeof errorMessage === 'string' && errorMessage
              ? errorMessage
              : 'PayHere could not start the checkout. Please try again.'
          );
          setIsSubmitting(false);
        },
      });
    } catch (submitError) {
      setError(
        submitError.response?.data?.message
          || submitError.message
          || 'Could not start the card payment. Please try again.'
      );
      setIsSubmitting(false);
    }
  }, [vacancy, pendingPaymentReference, checkoutState, navigate, vacancyTitle]);

  return (
    <div className="create-vacancy cyp-shell">
      <RecruiterSidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="create-vacancy__main">
        <TopBar
          user={{ name: 'Recruiter', role: 'Recruiter Account' }}
          notificationsCount={3}
          breadcrumbItems={[
            { label: 'Recruitment', path: '/recruiter/dashboard' },
            { label: 'Dashboard', path: '/recruiter/dashboard' },
            { label: 'Complete Your Purchase' },
          ]}
          searchPlaceholder="Search..."
          onSearch={(q) => console.log('Search:', q)}
          onNotificationClick={() => console.log('Notifications clicked')}
          onHamburgerClick={() => setSidebarOpen(true)}
        />

        <main className="cyp-content">
          {/* ── Back link ── */}
          <div className="cyp-back-row">
            <button
              type="button"
              className="cyp-back-link"
              onClick={() => navigate('/recruiter/select-payment', { state: checkoutState })}
            >
              <ArrowLeft size={16} />
              Back to Payment Method
            </button>
            <span className="cyp-back-label">Payment Details</span>
          </div>

          {/* ── Header ── */}
          <div className="cyp-header">
            <div className="cyp-header__text">
              <div className="cyp-header__title-row">
                <h1 className="cyp-title">Complete Your Purchase</h1>
                <span className="cyp-step-badge">
                  <Zap size={12} />
                  STEP 3 OF 3
                </span>
              </div>
              <p className="cyp-subtitle">
                Securely process your payment for the <strong>{vacancyTitle}</strong> vacancy listing.
              </p>
            </div>
            <div className="cyp-header__ssl">
              <ShieldCheck size={13} />
              SSL SECURED · 256-BIT
            </div>
          </div>

          <div className="cyp-accent-bar" />

          {/* ── Two-column layout ── */}
          <div className="cyp-layout">
            {/* ── Main Column ── */}
            <div className="cyp-main-col">
              {/* PayHere checkout card */}
              <div className="cyp-card">
                {/* Section header */}
                <div className="cyp-section-header">
                  <div className="cyp-section-header__icon">
                    <CreditCard size={14} />
                  </div>
                  <span className="cyp-section-header__label">CREDIT / DEBIT CARD VIA PAYHERE</span>
                  <div className="cyp-network-chips">
                    <span className="cyp-network-chip">VISA</span>
                    <span className="cyp-network-chip">MC</span>
                    <span className="cyp-network-chip">AMEX</span>
                  </div>
                  <div className="cyp-section-header__rule" />
                </div>

                <div className="cyp-form">
                  <p className="cyp-subtitle">
                    Card details are collected on PayHere&rsquo;s secure hosted checkout —
                    they never touch IntelliHire servers. Select <strong>Pay {TOTAL_PAYABLE} Now</strong>,
                    then complete the payment in the PayHere window that opens.
                  </p>

                  {error && (
                    <p className="cyp-field-error" role="alert">{error}</p>
                  )}
                </div>

                {/* Trust row */}
                <div className="cyp-trust-row">
                  <div className="cyp-trust-icon">
                    <ShieldCheck size={18} />
                  </div>
                  <div className="cyp-trust-content">
                    <span className="cyp-trust-label">
                      <CheckCircle2 size={13} />
                      PCI DSS Level 1 Gateway
                    </span>
                    <span className="cyp-trust-desc">
                      Payments are processed by PayHere. Your card details are never stored on our servers.
                    </span>
                  </div>
                </div>

                {/* Pay button */}
                <button
                  type="button"
                  className="btn btn-primary cyp-pay-btn"
                  onClick={handlePay}
                  disabled={isSubmitting || !vacancy}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 size={16} className="cyp-spin" />
                      Opening PayHere Checkout...
                    </>
                  ) : (
                    <>
                      Pay {TOTAL_PAYABLE} Now
                      <ArrowLeft size={16} style={{ transform: 'rotate(180deg)' }} />
                    </>
                  )}
                </button>

                <p className="cyp-terms">
                  By confirming payment, you agree to our{' '}
                  <span className="cyp-link">Terms of Service</span>,{' '}
                  <span className="cyp-link">Refund Policy</span>, and{' '}
                  <span className="cyp-link">Privacy Policy</span>.
                </p>
              </div>

              {/* Billing Address */}
              <div className="cyp-billing-card">
                <div className="cyp-billing-left">
                  <div className="cyp-billing-icon">
                    <Lock size={14} />
                  </div>
                  <div className="cyp-billing-text">
                    <span className="cyp-billing-label">SECURE CHECKOUT</span>
                    <span className="cyp-billing-value">
                      PayHere hosted checkout with 3D Secure verification where supported.
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* ── Right Rail ── */}
            <aside className="cv-rail">
              {/* Order Summary */}
              <section className="cv-card cv-rail-card cyp-order-summary">
                <h3 className="cyp-rail-heading">Order Summary</h3>
                <span className="cyp-rail-ref">{orderIdLabel}</span>

                {/* Vacancy line item */}
                <div className="cyp-vacancy-item">
                  <div className="cyp-vacancy-dot" />
                  <div className="cyp-vacancy-info">
                    <span className="cyp-vacancy-title">{vacancyTitle}</span>
                    <span className="cyp-vacancy-sub">Premium Vacancy Listing</span>
                  </div>
                </div>

                <div className="pv-rail-divider" />

                {/* Cost rows */}
                <div className="cyp-cost-rows">
                  {COST_ROWS.map((row, i) => (
                    <div
                      key={row.label}
                      className={`cyp-cost-row ${i === COST_ROWS.length - 1 ? 'cyp-cost-row--last' : ''}`}
                    >
                      <span className="cyp-cost-row__label">{row.label}</span>
                      <span className="cyp-cost-row__value">{row.value}</span>
                    </div>
                  ))}
                </div>

                <div className="pv-rail-divider" />

                {/* Total */}
                <div className="cyp-total-row">
                  <span className="cyp-total-label">Total Amount</span>
                  <span className="cyp-total-value">{TOTAL_PAYABLE}</span>
                </div>

                {/* Included list */}
                <div className="cyp-included">
                  <span className="cyp-included-heading">Included:</span>
                  <ul className="cyp-included-list">
                    {INCLUDED_ITEMS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <li key={item.label} className="cyp-included-item">
                          <CheckCircle2 size={13} className="cyp-included-check" />
                          <Icon size={13} className="cyp-included-icon" />
                          <span>{item.label}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {/* Footer status */}
                <div className="cyp-panel-footer">
                  <span className="cyp-panel-footer__left">
                    <Shield size={12} />
                    Safe &amp; Secure Payment
                  </span>
                  <span className="cyp-panel-footer__right">
                    <span className="cyp-panel-footer__dot" />
                    PayHere Gateway
                  </span>
                </div>
              </section>

              {/* Need Assistance */}
              <section className="cv-card cv-rail-card cyp-assist-panel">
                <div className="cyp-assist-header">
                  <div className="cyp-assist-icon">
                    <Headphones size={16} />
                  </div>
                  <h3 className="cyp-assist-title">Need Assistance?</h3>
                </div>
                <p className="cyp-assist-text">
                  Having trouble completing your payment? Our billing support team is available to help.
                  Reach out at{' '}
                  <span className="cyp-link">billing@intellihire.io</span>
                </p>
                <button type="button" className="btn cyp-assist-btn">
                  Open Support Ticket
                </button>
              </section>

              {/* Compliance Note */}
              <div className="cyp-compliance">
                <Shield size={12} />
                <span>
                  IntelliHire is Level 1 PCI DSS compliant. All transaction data is anonymised and protected per international financial data standards.
                </span>
              </div>
            </aside>
          </div>

          {/* ── Footer ── */}
          <footer className="cyp-footer">
            <div className="cyp-footer__left">
              <div className="cyp-footer__logo">
                <span className="sidebar-logo__box">IH</span>
                <div className="cyp-footer__brand">
                  <span className="cyp-footer__brand-name">IntelliHire Finance Suite</span>
                  <span className="cyp-footer__version">Secure Checkout v3.1.0</span>
                </div>
              </div>
            </div>
            <div className="cyp-footer__center">
              <div className="cyp-footer__links">
                <a href="#gdpr" className="cyp-footer__link" onClick={(e) => e.preventDefault()}>GDPR Compliance</a>
                <a href="#privacy" className="cyp-footer__link" onClick={(e) => e.preventDefault()}>Privacy Policy</a>
                <a href="#terms" className="cyp-footer__link" onClick={(e) => e.preventDefault()}>Payment Terms</a>
                <a href="#audit" className="cyp-footer__link" onClick={(e) => e.preventDefault()}>Audit History</a>
              </div>
            </div>
            <div className="cyp-footer__right">
              <span className="cyp-footer__copy">&copy; 2026 IntelliHire</span>
              <span className="cyp-footer__status">
                <span className="cyp-footer__status-dot" />
                System Operational
              </span>
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}

export default CompleteYourPurchasePage;
