'use client';

import { useEffect, useState } from 'react';
import Glass from './Glass';
import useLiquidSlider from './useLiquidSlider';
import { LayoutTemplate, Sparkles, Shapes } from 'lucide-react';
import { STICKY_COLORS } from '@/lib/boards/model';
import { templateList } from '@/lib/boards/templates';
import { TOOL, SHAPE_TOOLS, PEN_COLORS, MARKER_COLORS, PEN_WIDTHS, MARKER_WIDTHS } from './tools';

function ToolBtn({ icon: Icon, label, shortcut, hint, active, open, slide, onClick, ...rest }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={active}
      data-open={open || undefined}
      className="liquid-item group flex w-14 flex-col items-center justify-center gap-1 rounded-[18px] py-2"
      {...slide}
      {...rest}
    >
      <Icon className="liquid-icon h-5 w-5" strokeWidth={1.9} />
      {/* Labels need a tall window; shorter ones rely on the tooltip. */}
      <span className="hidden text-[10px] font-medium leading-3 [@media(min-height:880px)]:block">{label}</span>
      <span className="liquid-tip pointer-events-none absolute left-full top-1/2 z-10 ml-4 hidden -translate-y-1/2 whitespace-nowrap rounded-xl bg-neutral-900 px-3 py-2 text-left text-xs text-white shadow-lg group-hover:block">
        {label}
        {shortcut && <kbd className="ml-2 rounded bg-white/20 px-1.5 py-0.5 font-sans text-[10px]">{shortcut}</kbd>}
        {hint && <span className="mt-0.5 block text-[11px] text-neutral-300">{hint}</span>}
      </span>
    </button>
  );
}

const Divider = () => <div className="mx-2 my-1 h-px lg-line" />;

function Swatches({ colors, value, onChange, label }) {
  return (
    <div className="grid grid-cols-3 gap-3" role="group" aria-label={label}>
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          aria-label={`${label} ${c}`}
          aria-pressed={value === c}
          className={`h-7 w-7 rounded-full border border-black/10 transition-transform hover:scale-110 ${value === c ? 'lg-ring' : ''}`}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

export default function BoardToolbar({ tool, setTool, editable, pens, setPen, stickyColor, setStickyColor, onTemplate, aiOpen, onToggleAi }) {
  const [flyout, setFlyout] = useState(null); // 'shapes' | 'templates'
  const [lastShape, setLastShape] = useState('rect');

  useEffect(() => {
    if (SHAPE_TOOLS.includes(tool)) setLastShape(tool);
  }, [tool]);

  const pick = (id) => {
    setFlyout(null);
    setTool(id);
  };
  const shapeActive = SHAPE_TOOLS.includes(tool);
  const { listRef, listProps, itemProps, drop } = useLiquidSlider({ active: shapeActive ? 'shapes' : tool });
  const btn = (id) => {
    const t = TOOL[id];
    return <ToolBtn key={id} icon={t.icon} label={t.label} shortcut={t.key} hint={t.hint} active={tool === id} slide={itemProps(id)} onClick={() => pick(id)} />;
  };
  const drawing = tool === 'pen' || tool === 'marker';
  const style = drawing ? pens[tool] : null;

  return (
    <>
      {flyout && <div className="absolute inset-0 z-10" onPointerDown={() => setFlyout(null)} />}
      <div className="absolute left-4 top-1/2 z-20 flex -translate-y-1/2 items-center gap-3" data-testid="board-toolbar">
        <Glass as="nav" ref={listRef} lens aria-label="Board tools" className="liquid-list z-10 flex flex-col gap-0.5 rounded-[26px] p-1.5" {...listProps}>
          {btn('select')}
          {btn('hand')}
          {editable && (
            <>
              <Divider />
              {btn('pen')}
              {btn('marker')}
              {btn('eraser')}
              <Divider />
              {btn('sticky')}
              {btn('text')}
              <ToolBtn
                icon={shapeActive ? TOOL[lastShape].icon : Shapes}
                label="Shapes"
                hint="Box, ellipse, decision, database"
                active={shapeActive}
                open={flyout === 'shapes'}
                slide={itemProps('shapes')}
                aria-expanded={flyout === 'shapes'}
                onClick={() => setFlyout(flyout === 'shapes' ? null : 'shapes')}
              />
              {btn('connector')}
              {btn('frame')}
              <Divider />
              <ToolBtn
                icon={LayoutTemplate}
                label="Templates"
                open={flyout === 'templates'}
                slide={itemProps('templates')}
                aria-expanded={flyout === 'templates'}
                onClick={() => setFlyout(flyout === 'templates' ? null : 'templates')}
              />
            </>
          )}
          <ToolBtn icon={Sparkles} label="AI" hint="Diagrams, clusters, summaries, reviews" active={aiOpen} open={aiOpen} slide={itemProps('ai')} onClick={onToggleAi} />
          {drop}
        </Glass>

        {flyout === 'shapes' && (
          <Glass lens className="lg-pop w-52 rounded-3xl p-2" role="menu" aria-label="Shapes">
            {SHAPE_TOOLS.map((id) => {
              const t = TOOL[id];
              return (
                <button key={id} type="button" role="menuitem" onClick={() => pick(id)} className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm ${tool === id ? 'lg-on' : 'lg-ink lg-hover'}`}>
                  <t.icon className="h-5 w-5" strokeWidth={1.8} />
                  <span className="flex-1 text-left">{t.label}</span>
                  <kbd className="font-sans text-[11px] opacity-70">{t.key}</kbd>
                </button>
              );
            })}
          </Glass>
        )}
        {flyout === 'templates' && (
          <Glass deep className="lg-pop w-72 rounded-3xl" role="menu" aria-label="Templates">
            <div className="lg-scroll max-h-[70vh] space-y-0.5 overflow-y-auto p-2">
            {templateList().filter((t) => t.id !== 'blank').map((t) => (
              <button
                key={t.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setFlyout(null);
                  onTemplate(t.id);
                }}
                className="w-full rounded-2xl px-4 py-3 text-left text-sm lg-ink lg-hover"
              >
                <div className="font-medium">{t.name}</div>
                <div className="mt-0.5 text-xs lg-soft">{t.description}</div>
              </button>
            ))}
            </div>
          </Glass>
        )}
        {!flyout && drawing && editable && (
          <Glass lens className="lg-pop space-y-4 rounded-3xl p-4" data-testid="pen-options">
            <Swatches colors={tool === 'pen' ? PEN_COLORS : MARKER_COLORS} value={style.color} onChange={(color) => setPen(tool, { color })} label={`${TOOL[tool].label} colour`} />
            <div className="flex justify-between gap-1" role="group" aria-label="Thickness">
              {(tool === 'pen' ? PEN_WIDTHS : MARKER_WIDTHS).map((w, i) => (
                <button key={w} type="button" onClick={() => setPen(tool, { width: w })} aria-label={['Thin', 'Medium', 'Thick'][i]} aria-pressed={style.width === w} className={`grid h-8 w-8 place-items-center rounded-full ${style.width === w ? 'lg-line' : 'lg-hover'}`}>
                  <span className="rounded-full bg-neutral-800 dark:bg-neutral-100" style={{ width: 5 + i * 5, height: 5 + i * 5 }} />
                </button>
              ))}
            </div>
          </Glass>
        )}
        {!flyout && tool === 'sticky' && editable && (
          <Glass lens className="lg-pop rounded-3xl p-4">
            <Swatches colors={STICKY_COLORS} value={stickyColor} onChange={setStickyColor} label="Note colour" />
          </Glass>
        )}
      </div>
    </>
  );
}
