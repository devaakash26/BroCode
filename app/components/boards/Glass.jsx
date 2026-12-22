'use client';

import { forwardRef, useEffect, useId, useRef, useState } from 'react';
import './glass.css';

/**
 * Displacement map for a rounded pane: flat in the middle, and near the rim
 * each pixel points at the centre, so the edge bends the picture like a lens.
 * Red is x, green is y, 128 means "don't move".
 */
function lensMap(w, h, radius) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const r = Math.min(radius, w / 2, h / 2);
  const rim = Math.min(24, Math.min(w, h) / 2.4);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const px = x + 0.5 - w / 2;
      const py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - (w / 2 - r);
      const qy = Math.abs(py) - (h / 2 - r);
      let nx = 0;
      let ny = 0;
      let inside;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy);
        inside = r - len;
        nx = qx / len;
        ny = qy / len;
      } else if (qx > qy) {
        inside = r - qx;
        nx = 1;
      } else {
        inside = r - qy;
        ny = 1;
      }
      const m = inside < rim ? (1 - Math.max(0, inside) / rim) ** 2 : 0;
      img.data[i] = 128 - Math.sign(px) * nx * m * 127;
      img.data[i + 1] = 128 - Math.sign(py) * ny * m * 127;
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

// Only Chromium runs SVG filters on the backdrop; the rest get plain frosting.
const canRefract = () =>
  /Chrome\/\d/.test(navigator.userAgent) && !window.matchMedia('(prefers-reduced-transparency: reduce)').matches;

/**
 * A pane of glass. `lens` adds edge refraction, `deep` is for text-heavy panels.
 * `lens="settled"` is for big panes that animate their size: the map is only
 * redrawn once the size stops changing.
 */
const Glass = forwardRef(function Glass({ as: Tag = 'div', lens = false, deep = false, className = '', style, children, ...rest }, outerRef) {
  const ref = useRef(null);
  const id = `lg${useId().replace(/\W/g, '')}`;
  const [map, setMap] = useState(null);

  useEffect(() => {
    if (!lens || !canRefract()) return undefined;
    const el = ref.current;
    let raf = 0;
    let last = '';
    let wait = 0;
    const build = () => {
      raf = 0;
      // Layout size, not the on-screen box: entrance animations scale that.
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (!w || !h || last === `${w}x${h}`) return;
      last = `${w}x${h}`;
      setMap({ w, h, url: lensMap(w, h, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0) });
    };
    build();
    const ro = new ResizeObserver(() => {
      if (lens === 'settled') {
        if (last === `${el.offsetWidth}x${el.offsetHeight}`) return;
        last = '';
        setMap(null);
        clearTimeout(wait);
        wait = setTimeout(build, 90);
        return;
      }
      if (!raf) raf = requestAnimationFrame(build);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      clearTimeout(wait);
      cancelAnimationFrame(raf);
    };
  }, [lens]);

  return (
    <Tag
      ref={(el) => {
        ref.current = el;
        if (typeof outerRef === 'function') outerRef(el);
        else if (outerRef) outerRef.current = el;
      }}
      className={`lg-glass ${deep ? 'lg-deep' : ''} ${className}`}
      data-lens={map ? '' : undefined}
      style={map ? { ...style, '--lg-lens': `url(#${id})` } : style}
      {...rest}
    >
      {children}
      {map && (
        <svg aria-hidden="true" className="pointer-events-none absolute h-0 w-0">
          <filter id={id} x="0" y="0" width={map.w} height={map.h} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            <feImage href={map.url} x="0" y="0" width={map.w} height={map.h} preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={44} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
    </Tag>
  );
});

export default Glass;

/** Moves the rim light of every pane under `rootRef` with the pointer. */
export function useGlassLight(rootRef) {
  useEffect(() => {
    const fine = window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)');
    let raf = 0;
    let at = null;
    const light = () => {
      raf = 0;
      const panes = [...(rootRef.current?.querySelectorAll('.lg-glass') || [])];
      const boxes = panes.map((p) => p.getBoundingClientRect());
      panes.forEach((p, i) => {
        const b = boxes[i];
        const near = at.x > b.left - 180 && at.x < b.right + 180 && at.y > b.top - 180 && at.y < b.bottom + 180;
        // Leave panes that are out of reach alone, so they aren't repainted.
        if (!near && !p.dataset.lit) return;
        if (near) p.dataset.lit = '1';
        else delete p.dataset.lit;
        p.style.setProperty('--mx', `${at.x - b.left}px`);
        p.style.setProperty('--my', `${at.y - b.top}px`);
      });
    };
    const onMove = (e) => {
      // Never compete with drawing or dragging for frame time.
      if (e.buttons || !fine.matches) return;
      at = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(light);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, [rootRef]);
}

export function BrandTile({ className = 'h-8 w-8 rounded-[10px] text-base' }) {
  return <span aria-hidden="true" className={`lg-mark ${className}`}>B</span>;
}
