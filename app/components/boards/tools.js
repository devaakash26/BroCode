import {
  MousePointer2, Hand, Pencil, Highlighter, Eraser, StickyNote, Square, Circle, Diamond, Database, Type, MoveUpRight, Frame,
} from 'lucide-react';

// Every board tool once, shared by the side toolbar and the right-click menu.
// `edit` tools need editor access. Keys are handled in BoardCanvas (TOOL_KEYS).
export const TOOL = {
  select: { id: 'select', icon: MousePointer2, label: 'Select', key: 'V' },
  hand: { id: 'hand', icon: Hand, label: 'Pan', key: 'H' },
  pen: { id: 'pen', icon: Pencil, label: 'Pencil', key: 'P', edit: true },
  marker: { id: 'marker', icon: Highlighter, label: 'Marker', key: 'M', edit: true },
  eraser: { id: 'eraser', icon: Eraser, label: 'Eraser', key: 'E', edit: true, hint: 'Drag over strokes and arrows, click a shape' },
  sticky: { id: 'sticky', icon: StickyNote, label: 'Note', key: 'S', edit: true },
  text: { id: 'text', icon: Type, label: 'Text', key: 'T', edit: true },
  rect: { id: 'rect', icon: Square, label: 'Box', key: 'R', edit: true },
  ellipse: { id: 'ellipse', icon: Circle, label: 'Ellipse', key: 'O', edit: true },
  diamond: { id: 'diamond', icon: Diamond, label: 'Decision', key: 'D', edit: true },
  cylinder: { id: 'cylinder', icon: Database, label: 'Database', key: 'B', edit: true },
  connector: { id: 'connector', icon: MoveUpRight, label: 'Arrow', key: 'C', edit: true, hint: 'Drag from one shape to another' },
  frame: { id: 'frame', icon: Frame, label: 'Frame', key: 'F', edit: true },
};

export const SHAPE_TOOLS = ['rect', 'ellipse', 'diamond', 'cylinder'];

export const PEN_COLORS = ['#111827', '#dc2626', '#f59e0b', '#16a34a', '#2563eb', '#9333ea'];
export const MARKER_COLORS = ['#fde047', '#86efac', '#7dd3fc', '#f9a8d4', '#fdba74', '#c4b5fd'];
export const PEN_WIDTHS = [2, 4, 8];
export const MARKER_WIDTHS = [14, 22, 34];
export const DEFAULT_PENS = {
  pen: { color: PEN_COLORS[0], width: 4, opacity: 1 },
  marker: { color: MARKER_COLORS[0], width: 22, opacity: 0.45 },
};
