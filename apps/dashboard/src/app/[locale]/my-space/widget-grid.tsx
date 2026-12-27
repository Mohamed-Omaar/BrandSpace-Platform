'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  DropdownMenu,
  GripIcon,
  PrototypeIcon,
  edgeScroll,
  useMeasuredStyle,
  usePressDrag,
} from '@brandspace/ui';
import {
  SPACE_COLUMNS,
  type SpaceBox,
  type SpaceLayout,
  type SpaceWidgetId,
  type SpaceWidth,
} from '@brandspace/collaboration/space-layout';
import { GAP_PX, ROW_PX, moveTo, nudge, pack, resizeTo, rowsOf, widthFor } from './grid';
import { say, type Words } from './words';

/**
 * MY SPACE (D-628) — WIDGETS A PERSON CAN ARRANGE.
 *
 * Three ways to do the same thing, so none is needed: drag the grip (or the
 * header, with a mouse) and the corner; the grip's arrow keys, with Shift to
 * resize; and the widget's own menu, for a single press (WCAG 2.5.7). All of
 * them end in `onLayout`, which is the one place a change is kept.
 *
 * Before it is measured the grid is the stylesheet's plain one, which draws
 * the default arrangement, so the first paint is already the page.
 */

type Step = { readonly x: -1 | 0 | 1; readonly y: -1 | 0 | 1 };

interface Drag {
  readonly id: SpaceWidgetId;
  readonly resize: boolean;
  /** The widget where the pointer went down, in pixels from the grid's start. */
  readonly start: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
  readonly grab: { readonly x: number; readonly y: number };
  readonly boxes: readonly SpaceBox[];
}

export interface SpaceWidgetView {
  readonly id: SpaceWidgetId;
  readonly title: string;
  readonly actions?: ReactNode;
  readonly body: ReactNode;
}

export function WidgetGrid({
  widgets,
  layout,
  onLayout,
  t,
}: {
  readonly widgets: readonly SpaceWidgetView[];
  readonly layout: SpaceLayout;
  readonly onLayout: (next: SpaceLayout) => void;
  readonly t: Words;
}) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: SpaceWidth; px: number; rtl: boolean } | null>(null);
  // The first placing is where they are, not somewhere they move to.
  const [glides, setGlides] = useState(false);
  const [preview, setPreview] = useState<{
    readonly boxes: readonly SpaceBox[];
    readonly id: SpaceWidgetId;
    readonly resize: boolean;
    readonly held: {
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    };
  } | null>(null);
  const [spoken, setSpoken] = useState('');
  const drag = useRef<Drag | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const stopScroll = useRef<(() => void) | null>(null);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return undefined;
    const measure = () =>
      setSize({
        width: widthFor(grid.clientWidth, window.innerWidth),
        px: grid.clientWidth,
        rtl: getComputedStyle(grid).direction === 'rtl',
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  const measured = size !== null;
  useEffect(() => {
    if (!measured) return undefined;
    // The second frame: by then the first has been drawn in place.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setGlides(true));
    });
    return () => cancelAnimationFrame(frame);
  }, [measured]);

  const width = size?.width ?? 'wide';
  const hidden = layout.hidden;
  const boxes = preview?.boxes ?? pack(layout[width], hidden, width);
  const columns = SPACE_COLUMNS[width];
  const column = size ? (size.px - GAP_PX * (columns - 1)) / columns : 0;
  const stepX = column + GAP_PX;
  const stepY = ROW_PX + GAP_PX;
  const pixels = (box: SpaceBox) => ({
    x: box.x * stepX,
    y: box.y * stepY,
    w: box.w * stepX - GAP_PX,
    h: box.h * stepY - GAP_PX,
  });

  const keep = useCallback(
    (next: readonly SpaceBox[], id: SpaceWidgetId) => {
      onLayout({ ...layout, [width]: next });
      const box = next.find((candidate) => candidate.id === id);
      const title = widgets.find((widget) => widget.id === id)?.title ?? '';
      if (box) {
        setSpoken(
          say(t, 'mySpace.widget.placed', {
            name: title,
            column: box.x + 1,
            row: box.y + 1,
            width: box.w,
            height: box.h,
          }),
        );
      }
    },
    [layout, onLayout, t, widgets, width],
  );

  usePressDrag(gridRef, {
    selector: '[data-grip], [data-corner], [data-widget-head]',
    ignore:
      '[data-widget-head] :is(button:not([data-grip]), a, input, [role="menu"], [role="dialog"])',
    // A finger on the header scrolls the page; only the two handles drag.
    touch: (source) => (source.hasAttribute('data-widget-head') ? 'never' : 'now'),
    onStart: (source) => {
      const id = source.closest<HTMLElement>('[data-widget]')?.dataset['widget'];
      const box = boxes.find((candidate) => candidate.id === id);
      const grid = gridRef.current;
      if (!box || !grid || !size) return false;
      drag.current = {
        id: box.id,
        resize: source.hasAttribute('data-corner'),
        start: pixels(box),
        grab: { x: Number.NaN, y: Number.NaN },
        boxes,
      };
      stopScroll.current = edgeScroll(grid, () => pointer.current.y || window.innerHeight / 2);
      return true;
    },
    onMove: ({ dx, dy, x, y }) => {
      const grid = gridRef.current;
      let held = drag.current;
      if (!held || !grid || !size) return;
      pointer.current = { x, y };
      const rect = grid.getBoundingClientRect();
      // From the grid's own start edge, so scrolling and direction both hold.
      const at = { x: size.rtl ? rect.right - x : x - rect.left, y: y - rect.top };
      if (Number.isNaN(held.grab.x)) {
        held = { ...held, grab: { x: at.x - (size.rtl ? -dx : dx), y: at.y - dy } };
        drag.current = held;
      }
      const moved = { x: at.x - held.grab.x, y: at.y - held.grab.y };
      const { start } = held;
      if (held.resize) {
        const next = resizeTo(held.boxes, hidden, width, held.id, {
          w: Math.round((start.w + moved.x + GAP_PX) / stepX),
          h: Math.round((start.h + moved.y + GAP_PX) / stepY),
        });
        const live = {
          ...start,
          w: Math.min(Math.max(start.w + moved.x, column), size.px - start.x),
          h: Math.max(start.h + moved.y, ROW_PX * 3),
        };
        setPreview({ boxes: next, id: held.id, resize: true, held: live });
        return;
      }
      const live = { ...start, x: start.x + moved.x, y: start.y + moved.y };
      const next = moveTo(held.boxes, hidden, width, held.id, {
        x: Math.round(live.x / stepX),
        y: Math.round(live.y / stepY),
      });
      setPreview({ boxes: next, id: held.id, resize: false, held: live });
    },
    onEnd: (commit) => {
      stopScroll.current?.();
      const held = drag.current;
      drag.current = null;
      setPreview(null);
      if (commit && held && preview) keep(preview.boxes, held.id);
    },
  });

  const move = (id: SpaceWidgetId, step: Step) => keep(nudge(boxes, hidden, width, id, step), id);
  const grow = (id: SpaceWidgetId, by: { readonly w: number; readonly h: number }) => {
    const box = boxes.find((candidate) => candidate.id === id);
    if (!box) return;
    keep(resizeTo(boxes, hidden, width, id, { w: box.w + by.w, h: box.h + by.h }), id);
  };

  const onGripKey = (event: KeyboardEvent<HTMLElement>, id: SpaceWidgetId) => {
    const start = size?.rtl ? 1 : -1;
    const steps: Record<string, Step> = {
      ArrowLeft: { x: start, y: 0 } as Step,
      ArrowRight: { x: -start, y: 0 } as Step,
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    if (event.shiftKey) grow(id, { w: step.x, h: step.y });
    else move(id, step);
    const grip = event.currentTarget;
    requestAnimationFrame(() => grip.scrollIntoView({ block: 'nearest' }));
  };

  useMeasuredStyle(gridRef, {
    '--ms-grid-h': `${Math.max(0, rowsOf(boxes, hidden) * stepY - GAP_PX)}px`,
  });

  const target = preview ? boxes.find((box) => box.id === preview.id) : undefined;

  return (
    <>
      <div
        ref={gridRef}
        className="bsp-ms-grid"
        data-placed={size ? '' : undefined}
        data-glides={glides ? '' : undefined}
        data-width={size?.width}
        data-testid="my-space-grid"
      >
        {target ? <Ghost box={pixels(target)} /> : null}
        {widgets
          .filter((widget) => !hidden.includes(widget.id))
          .map((widget) => {
            const box = boxes.find((candidate) => candidate.id === widget.id);
            if (!box) return null;
            const live = preview?.id === widget.id ? preview : null;
            return (
              <Widget
                key={widget.id}
                widget={widget}
                place={size ? (live?.held ?? pixels(box)) : null}
                box={box}
                live={live ? (live.resize ? 'resize' : 'move') : undefined}
                width={width}
                t={t}
                onKey={(event) => onGripKey(event, widget.id)}
                onMove={(step) => move(widget.id, step)}
                onGrow={(by) => grow(widget.id, by)}
                onHide={() => onLayout({ ...layout, hidden: [...hidden, widget.id] })}
              />
            );
          })}
      </div>
      <p className="bsp-ms-sr" role="status" data-testid="my-space-placed">
        {spoken}
      </p>
    </>
  );
}

type Place = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

const placeValues = (place: Place) => ({
  '--ms-x': `${place.x}px`,
  '--ms-y': `${place.y}px`,
  '--ms-w': `${place.w}px`,
  '--ms-h': `${place.h}px`,
});

function Ghost({ box }: { readonly box: Place }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useMeasuredStyle(ref, placeValues(box));
  return <div ref={ref} className="bsp-ms-ghost" aria-hidden="true" />;
}

function Widget({
  widget,
  place,
  box,
  live,
  width,
  t,
  onKey,
  onMove,
  onGrow,
  onHide,
}: {
  readonly widget: SpaceWidgetView;
  readonly place: Place | null;
  readonly box: SpaceBox;
  readonly live: 'move' | 'resize' | undefined;
  readonly width: SpaceWidth;
  readonly t: Words;
  readonly onKey: (event: KeyboardEvent<HTMLElement>) => void;
  readonly onMove: (step: Step) => void;
  readonly onGrow: (by: { readonly w: number; readonly h: number }) => void;
  readonly onHide: () => void;
}) {
  const ref = useRef<HTMLElement | null>(null);
  useMeasuredStyle(ref, place ? placeValues(place) : {});
  const titleId = `my-space-${widget.id}-title`;
  const across = width !== 'narrow';
  const choices: readonly (readonly [string, () => void])[] = [
    ['up', () => onMove({ x: 0, y: -1 })],
    ['down', () => onMove({ x: 0, y: 1 })],
    ...(across
      ? ([
          ['back', () => onMove({ x: -1, y: 0 })],
          ['forward', () => onMove({ x: 1, y: 0 })],
          ['wider', () => onGrow({ w: 1, h: 0 })],
          ['narrower', () => onGrow({ w: -1, h: 0 })],
        ] as const)
      : []),
    ['taller', () => onGrow({ w: 0, h: 1 })],
    ['shorter', () => onGrow({ w: 0, h: -1 })],
    ['hide', onHide],
  ];
  return (
    <section
      ref={ref}
      className="bsp-card bsp-ms-w"
      aria-labelledby={titleId}
      data-widget={widget.id}
      data-live={live}
      data-box={`${box.x},${box.y},${box.w},${box.h}`}
      data-testid={`my-space-widget-${widget.id}`}
    >
      <header className="bsp-ms-w-head" data-widget-head="">
        <button
          type="button"
          className="bsp-ms-grip"
          data-grip=""
          aria-label={say(t, 'mySpace.widget.grip', { name: widget.title })}
          onKeyDown={onKey}
          data-testid={`my-space-grip-${widget.id}`}
        >
          <GripIcon size={16} />
        </button>
        <h2 id={titleId} className="bsp-ms-w-title">
          {widget.title}
        </h2>
        {widget.actions}
        <DropdownMenu
          label={say(t, 'mySpace.widget.options', { name: widget.title })}
          triggerContent={
            <>
              <span className="bsp-ms-sr">
                {say(t, 'mySpace.widget.options', { name: widget.title })}
              </span>
              <PrototypeIcon glyph="more" size={16} />
            </>
          }
          triggerClassName="bsp-ms-ib"
          affordance={null}
          testId={`my-space-options-${widget.id}`}
        >
          {choices.map(([name, act]) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              className="bsp-ms-mi"
              onClick={act}
              data-testid={`my-space-${widget.id}-${name}`}
            >
              {t[`mySpace.widget.${name}`]}
            </button>
          ))}
        </DropdownMenu>
      </header>
      <div className="bsp-ms-w-body">{widget.body}</div>
      <span
        className="bsp-ms-corner"
        data-corner=""
        aria-hidden="true"
        data-testid={`my-space-corner-${widget.id}`}
      />
    </section>
  );
}
