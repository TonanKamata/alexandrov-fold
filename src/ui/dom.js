// The DOM and the browser: elements, stored settings, reduced motion.
export const $ = id => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => {  // ariaLabel: 'x' sets the attribute aria-label
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('aria')) n.setAttribute('aria-' + k.slice(4).toLowerCase(), v); else n[k] = v;
  }
  n.append(...kids);
  return n;
};
export const store = {                             // null and false where nothing can be stored
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
};
export const still = matchMedia('(prefers-reduced-motion: reduce)');
