// CNIL-compliant GDPR consent banner (equal Accept/Refuse weight, revocable)
// + lightweight self-hosted client error monitoring (report_client_error RPC).

const CONSENT_KEY = 'allonssy_consent_v1';

export function getConsent() {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.choice === 'accepted' || parsed?.choice === 'refused') return parsed;
  } catch {}
  return null;
}

export function hasMarketingConsent() {
  return getConsent()?.choice === 'accepted';
}

export function saveConsent(choice) {
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({
      choice: choice === 'accepted' ? 'accepted' : 'refused',
      updated_at: new Date().toISOString(),
      version: 1,
    }));
  } catch {}
}

export function mountConsentBanner(container, { lang = 'fr', hasTrackers = false, onAccept, onChange } = {}) {
  const en = lang === 'en';
  const text = (fr, e) => (en ? e : fr);
  if (!hasTrackers) return;

  const existing = document.getElementById('sf-consent-banner');
  if (existing) existing.remove();

  // Ensure footer always has a revocable "Cookies" link
  const footerShell = container?.querySelector('footer .sf-shell') || container?.querySelector('footer');
  if (footerShell && !footerShell.querySelector('#sf-cookies-btn')) {
    const btn = document.createElement('button');
    btn.id = 'sf-cookies-btn';
    btn.type = 'button';
    btn.className = 'sf-loyalty-trigger';
    btn.textContent = text('🍪 Cookies', '🍪 Cookies');
    btn.onclick = () => showBanner();
    footerShell.appendChild(btn);
  }

  function showBanner() {
    document.getElementById('sf-consent-banner')?.remove();
    const bar = document.createElement('div');
    bar.id = 'sf-consent-banner';
    bar.className = 'sf-consent-banner';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', text('Préférences cookies', 'Cookie preferences'));
    bar.innerHTML = `
      <div class="sf-consent-copy">
        <strong>${text('Respect de votre vie privée', 'Your privacy matters')}</strong>
        <span>${text(
          'Ce site utilise des cookies de mesure d’audience et marketing (GA4, Meta, TikTok) uniquement avec votre accord. Vous pouvez refuser sans impact sur votre commande.',
          'This site uses analytics and marketing cookies (GA4, Meta, TikTok) only with your consent. Refusing has no impact on ordering.'
        )}</span>
      </div>
      <div class="sf-consent-actions">
        <button type="button" data-consent="refused" class="sf-consent-btn">${text('Refuser', 'Refuse')}</button>
        <button type="button" data-consent="accepted" class="sf-consent-btn">${text('Accepter', 'Accept')}</button>
      </div>
    `;
    document.body.appendChild(bar);
    bar.querySelectorAll('[data-consent]').forEach(btn => {
      btn.addEventListener('click', () => {
        const choice = btn.getAttribute('data-consent');
        saveConsent(choice);
        bar.remove();
        if (choice === 'accepted' && typeof onAccept === 'function') onAccept();
        if (typeof onChange === 'function') onChange(choice);
      });
    });
  }

  if (!getConsent()) showBanner();
}

// Lightweight self-hosted error reporter (reports to public.report_client_error)
let errorHooksInstalled = false;
const reportedKeys = new Set();

export function initErrorMonitoring({ source = 'restaurant_web', storeSlug = null, supabase = null } = {}) {
  if (errorHooksInstalled || !supabase) return;
  errorHooksInstalled = true;

  function sendError(severity, message, stack) {
    const cleanMsg = String(message || '').trim().slice(0, 500);
    if (!cleanMsg || /ResizeObserver loop|Script error\.?/i.test(cleanMsg)) return;
    const dedupeKey = `${severity}:${cleanMsg.slice(0, 120)}`;
    if (reportedKeys.has(dedupeKey) || reportedKeys.size > 15) return;
    reportedKeys.add(dedupeKey);
    try {
      supabase.rpc('report_client_error', {
        p_source: source,
        p_message: cleanMsg,
        p_stack: stack ? String(stack).slice(0, 2000) : null,
        p_page_url: location.href.slice(0, 500),
        p_store_slug: storeSlug || null,
        p_severity: severity,
        p_user_agent: (navigator.userAgent || '').slice(0, 300),
      }).then(() => {}).catch(() => {});
    } catch {}
  }

  window.addEventListener('error', (e) => {
    sendError('error', e?.message || 'Runtime error', e?.error?.stack || `${e?.filename || ''}:${e?.lineno || ''}`);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e?.reason;
    sendError('error', r?.message || String(r || 'Unhandled rejection'), r?.stack || null);
  });
}
